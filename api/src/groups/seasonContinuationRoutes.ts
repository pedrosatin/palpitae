import type { Hono } from 'hono'
import { hasPilotAccess } from '../auth/permissions'
import { requireAuth } from '../auth/middleware'
import { hashUserId, logEvent } from '../observability'
import { readRecentSignupFlag } from '../observability/inviteFunnel'
import type { AppContext } from '../types'
import { isPilotGroupBlocked } from './membership'
import { tryInsertGroupMember } from './joinMember'
import { JOIN_REQUEST_ALREADY_MEMBER } from './joinRequests'
import { sendSeasonContinuationEmails } from '../notifications/seasonContinuationEmail'
import {
  continueGroupToNextSeason,
  findNextSeasonCompetition,
  findSuccessorGroupId,
  listPendingSeasonInvites,
  SEASON_CONTINUE_INVITE_GONE,
  SEASON_CONTINUE_INVITE_NOT_FOUND,
} from './seasonContinuation'

type GroupsApp = Hono<AppContext>

export function registerSeasonContinuationRoutes(router: GroupsApp) {
  router.get('/season-invites', requireAuth, async (c) => {
    const userId = c.get('userId')
    try {
      const invites = await listPendingSeasonInvites(c.env.DB, userId)
      return c.json({
        invites: invites.map((invite) => ({
          id: invite.id,
          group_id: invite.target_group_id,
          group_name: invite.group_name,
          competition_id: invite.competition_id,
          competition_name: invite.competition_name,
          season: invite.season,
          source_group_name: invite.source_group_name,
        })),
      })
    } catch (error) {
      console.error('[groups] Error listing season invites for user %s:', userId, error)
      return c.json({ error: 'Erro ao carregar convites' }, 500)
    }
  })

  router.post('/season-invites/:inviteId/accept', requireAuth, async (c) => {
    const userId = c.get('userId')
    const inviteId = c.req.param('inviteId')
    const db = c.env.DB

    const invite = await db
      .prepare(
        `SELECT i.id, i.target_group_id, i.status, g.name, g.max_members, g.deleted_at
         FROM group_season_invites i
         JOIN groups g ON g.id = i.target_group_id
         WHERE i.id = ? AND i.user_id = ?`,
      )
      .bind(inviteId, userId)
      .first<{
        id: string
        target_group_id: string
        status: string
        name: string
        max_members: number
        deleted_at: string | null
      }>()

    if (!invite || invite.deleted_at) {
      return c.json({ error: SEASON_CONTINUE_INVITE_NOT_FOUND }, 404)
    }
    if (invite.status !== 'pending') {
      return c.json({ error: SEASON_CONTINUE_INVITE_GONE }, 409)
    }
    if (await isPilotGroupBlocked(c, db, invite.target_group_id)) {
      return c.json({ error: SEASON_CONTINUE_INVITE_NOT_FOUND }, 404)
    }

    const claimed = await db
      .prepare(
        `UPDATE group_season_invites
         SET status = 'accepted', decided_at = datetime('now')
         WHERE id = ? AND user_id = ? AND status = 'pending'`,
      )
      .bind(inviteId, userId)
      .run()
    if (!claimed.meta.changes) {
      return c.json({ error: SEASON_CONTINUE_INVITE_GONE }, 409)
    }

    const inserted = await tryInsertGroupMember(
      db,
      { id: invite.target_group_id, max_members: invite.max_members },
      userId,
      null,
    )
    if (!inserted.ok) {
      await db
        .prepare(
          `UPDATE group_season_invites
           SET status = 'pending', decided_at = NULL
           WHERE id = ? AND status = 'accepted'`,
        )
        .bind(inviteId)
        .run()
      if (inserted.error === JOIN_REQUEST_ALREADY_MEMBER || inserted.status === 409) {
        const member = await db
          .prepare('SELECT id FROM group_members WHERE group_id = ? AND user_id = ?')
          .bind(invite.target_group_id, userId)
          .first()
        if (member) {
          await db
            .prepare(
              `UPDATE group_season_invites
               SET status = 'accepted', decided_at = datetime('now')
               WHERE id = ?`,
            )
            .bind(inviteId)
            .run()
          return c.json({ group: { id: invite.target_group_id, name: invite.name } })
        }
      }
      return c.json({ error: inserted.error }, inserted.status)
    }

    logEvent(c.env.AE, 'group_joined', {
      blobs: [
        invite.target_group_id,
        await hashUserId(userId),
        'continuar_temporada',
        await readRecentSignupFlag(db, inserted.memberId),
      ],
    })
    logEvent(c.env.AE, 'season_invite_accepted', {
      blobs: [invite.target_group_id, await hashUserId(userId)],
    })

    return c.json({ group: { id: invite.target_group_id, name: invite.name } })
  })

  router.post('/season-invites/:inviteId/ignore', requireAuth, async (c) => {
    const userId = c.get('userId')
    const inviteId = c.req.param('inviteId')
    const db = c.env.DB

    const updated = await db
      .prepare(
        `UPDATE group_season_invites
         SET status = 'ignored', decided_at = datetime('now')
         WHERE id = ? AND user_id = ? AND status = 'pending'`,
      )
      .bind(inviteId, userId)
      .run()

    if (!updated.meta.changes) {
      const existing = await db
        .prepare('SELECT id, status FROM group_season_invites WHERE id = ? AND user_id = ?')
        .bind(inviteId, userId)
        .first<{ id: string; status: string }>()
      if (!existing) return c.json({ error: SEASON_CONTINUE_INVITE_NOT_FOUND }, 404)
      return c.json({ error: SEASON_CONTINUE_INVITE_GONE }, 409)
    }

    logEvent(c.env.AE, 'season_invite_ignored', {
      blobs: [await hashUserId(userId)],
    })
    return c.json({ ok: true })
  })

  router.post('/:id/continue-season', requireAuth, async (c) => {
    const userId = c.get('userId')
    const groupId = c.req.param('id')
    const db = c.env.DB

    if (await isPilotGroupBlocked(c, db, groupId)) {
      return c.json({ error: 'Grupo não encontrado' }, 404)
    }

    const canSeePilot = hasPilotAccess(c.get('userIdentity'), c.env)
    const result = await continueGroupToNextSeason(db, groupId, userId, canSeePilot)
    if (!result.ok) return c.json({ error: result.error }, result.status)

    let emailUserIds = result.inviteUserIds
    if (!emailUserIds.length) {
      const { results: pending } = await db
        .prepare(
          `SELECT DISTINCT user_id FROM group_season_invites
           WHERE target_group_id = ? AND status = 'pending'`,
        )
        .bind(result.group.id)
        .all<{ user_id: string }>()
      emailUserIds = pending.map((p) => p.user_id)
    }
    if (emailUserIds.length) {
      c.executionCtx.waitUntil(
        sendSeasonContinuationEmails(c.env, result.next, emailUserIds),
      )
    }

    logEvent(c.env.AE, 'group_season_continued', {
      blobs: [
        groupId,
        result.group.id,
        result.next.id,
        await hashUserId(userId),
        result.created ? '1' : '0',
      ],
      doubles: [result.inviteUserIds.length],
    })

    return c.json(
      {
        group: result.group,
        created: result.created,
        invites_created: result.inviteUserIds.length,
      },
      result.created ? 201 : 200,
    )
  })
}

export async function nextSeasonForOwnerGroup(
  db: D1Database,
  group: { id: string; competition_id: string; owner_user_id: string },
  userId: string,
  canSeePilot: boolean,
) {
  if (group.owner_user_id !== userId) return null
  const next = await findNextSeasonCompetition(db, group.competition_id)
  if (!next || (next.visibility === 'pilot' && !canSeePilot)) return null
  const successor_group_id = await findSuccessorGroupId(db, group.id)
  return {
    competition_id: next.id,
    competition_name: next.name,
    season: next.season,
    successor_group_id,
  }
}

