import { type Context, Hono } from 'hono'
import * as v from 'valibot'
import { requireAuth } from '../auth/middleware'
import { preseasonPendingSql } from '../competitions/preseason'
import { getGroupMembership, isPilotBlocked, isPilotGroupBlocked } from '../groups/membership'
import { validateJson } from '../http/validateJson'
import { isMatchLocked, lockedSql, SQL_NOW } from '../matches/locking'
import { hashUserId, logEvent } from '../observability'
import type { AppContext } from '../types'

export const DOUBLE_MATCH_REQUIRED_MSG = 'group_id e match_id são obrigatórios'
export const DOUBLE_MATCH_NOT_FOUND_MSG = 'Jogo não encontrado nesta competição'
export const DOUBLE_MATCH_LOCKED_MSG = 'Jogo em dobro travado: o jogo já começou'
export const DOUBLE_MATCH_CURRENT_LOCKED_MSG =
  'Jogo em dobro travado: o jogo escolhido nesta rodada já começou'
export const DOUBLE_MATCH_DISABLED_MSG = 'O jogo em dobro está desligado neste grupo'

const nonEmptyString = v.pipe(v.string(), v.minLength(1))

const putDoubleMatchSchema = v.object({
  group_id: nonEmptyString,
  match_id: nonEmptyString,
})

type DoubleMatchMatch = {
  id: string
  round: string | null
  start_time: string
  status: string
  postponed: number
  locked_at: string | null
}

type CurrentPick = DoubleMatchMatch & { match_id: string }

type MemberAccess = { doubleMatchEnabled: boolean }

async function requireMember(
  c: Context<AppContext>,
  groupId: string,
): Promise<MemberAccess | Response> {
  const db = c.env.DB
  const membership = await getGroupMembership(db, groupId, c.get('userId'))
  const blocked = membership
    ? isPilotBlocked(c, membership.competition_visibility)
    : await isPilotGroupBlocked(c, db, groupId)
  if (blocked) return c.json({ error: 'Grupo não encontrado' }, 404)
  if (!membership) return c.json({ error: 'Acesso negado' }, 403)
  return { doubleMatchEnabled: membership.double_match_enabled === 1 }
}

function fetchGroupMatch(db: D1Database, groupId: string, matchId: string) {
  return db
    .prepare(
      `SELECT m.id, m.round, m.start_time, m.status, m.postponed, m.locked_at
       FROM matches m
       JOIN groups g ON g.competition_id = m.competition_id
       JOIN competitions c ON c.id = m.competition_id
       WHERE m.id = ? AND g.id = ? AND NOT (${preseasonPendingSql})`,
    )
    .bind(matchId, groupId)
    .first<DoubleMatchMatch>()
}

function fetchCurrentPick(db: D1Database, groupId: string, userId: string, round: string) {
  return db
    .prepare(
      `SELECT d.match_id, m.id, m.round, m.start_time, m.status, m.postponed, m.locked_at
       FROM double_matches d JOIN matches m ON m.id = d.match_id
       WHERE d.group_id = ? AND d.user_id = ? AND d.round = ?`,
    )
    .bind(groupId, userId, round)
    .first<CurrentPick>()
}

const router = new Hono<AppContext>()

router.get('/', requireAuth, async (c) => {
  const groupId = c.req.query('group_id')
  if (!groupId) return c.json({ error: 'group_id é obrigatório' }, 400)
  const access = await requireMember(c, groupId)
  if (access instanceof Response) return access
  if (!access.doubleMatchEnabled) return c.json({ error: DOUBLE_MATCH_DISABLED_MSG }, 422)

  const { results } = await c.env.DB.prepare(
    `SELECT d.round, d.match_id, CASE WHEN ${lockedSql()} THEN 1 ELSE 0 END AS locked
     FROM double_matches d JOIN matches m ON m.id = d.match_id
     WHERE d.group_id = ? AND d.user_id = ?
     ORDER BY d.round`,
  )
    .bind(new Date().toISOString(), groupId, c.get('userId'))
    .all<{ round: string; match_id: string; locked: number }>()

  return c.json({
    double_matches: results.map((r) => ({ ...r, locked: r.locked === 1 })),
  })
})

router.put(
  '/',
  requireAuth,
  validateJson(putDoubleMatchSchema, () => DOUBLE_MATCH_REQUIRED_MSG),
  async (c) => {
    const userId = c.get('userId')
    const { group_id, match_id } = c.req.valid('json')
    const db = c.env.DB

    const access = await requireMember(c, group_id)
    if (access instanceof Response) return access
    if (!access.doubleMatchEnabled) return c.json({ error: DOUBLE_MATCH_DISABLED_MSG }, 422)

    const match = await fetchGroupMatch(db, group_id, match_id)
    if (!match || match.round === null) {
      return c.json({ error: DOUBLE_MATCH_NOT_FOUND_MSG }, 404)
    }

    const now = new Date().toISOString()
    if (isMatchLocked(match, now)) return c.json({ error: DOUBLE_MATCH_LOCKED_MSG }, 422)

    const current = await fetchCurrentPick(db, group_id, userId, match.round)
    if (current?.match_id === match_id) {
      return c.json({ ok: true, round: match.round, match_id })
    }
    if (current && isMatchLocked(current, now)) {
      return c.json({ error: DOUBLE_MATCH_CURRENT_LOCKED_MSG }, 422)
    }

    const written = await db
      .prepare(
        `INSERT INTO double_matches (group_id, user_id, round, match_id, updated_at)
         SELECT ?, ?, m.round, m.id, ?
         FROM matches m
         JOIN groups g ON g.id = ? AND g.double_match_enabled = 1
         WHERE m.id = ? AND m.round = ? AND NOT ${lockedSql('m', SQL_NOW)}
         ON CONFLICT (group_id, user_id, round) DO UPDATE SET
           match_id = excluded.match_id,
           updated_at = excluded.updated_at
         WHERE NOT EXISTS (SELECT 1 FROM matches cur
           WHERE cur.id = double_matches.match_id AND ${lockedSql('cur', SQL_NOW)})`,
      )
      .bind(group_id, userId, now, group_id, match_id, match.round)
      .run()
    if (written.meta.changes === 0) {
      const config = await db
        .prepare('SELECT double_match_enabled FROM groups WHERE id = ?')
        .bind(group_id)
        .first<{ double_match_enabled: number }>()
      if (config?.double_match_enabled !== 1) {
        return c.json({ error: DOUBLE_MATCH_DISABLED_MSG }, 422)
      }
      return c.json({ error: DOUBLE_MATCH_LOCKED_MSG }, 422)
    }

    logEvent(c.env.AE, 'double_match_chosen', {
      blobs: [group_id, match.round, await hashUserId(userId), current ? 'swap' : 'choose'],
      doubles: [1],
    })

    return c.json({ ok: true, round: match.round, match_id })
  },
)

router.delete('/', requireAuth, async (c) => {
  const groupId = c.req.query('group_id')
  const matchId = c.req.query('match_id')
  if (!groupId || !matchId) return c.json({ error: DOUBLE_MATCH_REQUIRED_MSG }, 400)
  const access = await requireMember(c, groupId)
  if (access instanceof Response) return access
  if (!access.doubleMatchEnabled) return c.json({ error: DOUBLE_MATCH_DISABLED_MSG }, 422)

  const db = c.env.DB
  const match = await fetchGroupMatch(db, groupId, matchId)
  if (!match) return c.json({ error: DOUBLE_MATCH_NOT_FOUND_MSG }, 404)
  if (isMatchLocked(match, new Date().toISOString())) {
    return c.json({ error: DOUBLE_MATCH_LOCKED_MSG }, 422)
  }

  const removed = await db
    .prepare(
      `DELETE FROM double_matches
       WHERE group_id = ? AND user_id = ? AND match_id = ?
         AND NOT EXISTS (SELECT 1 FROM matches m
           WHERE m.id = double_matches.match_id AND ${lockedSql('m', SQL_NOW)})`,
    )
    .bind(groupId, c.get('userId'), matchId)
    .run()
  if (removed.meta.changes === 0) {
    const stillThere = await db
      .prepare('SELECT 1 FROM double_matches WHERE group_id = ? AND user_id = ? AND match_id = ?')
      .bind(groupId, c.get('userId'), matchId)
      .first()
    if (stillThere) return c.json({ error: DOUBLE_MATCH_LOCKED_MSG }, 422)
  }
  return c.json({ ok: true })
})

export { router as doubleMatchRouter }
