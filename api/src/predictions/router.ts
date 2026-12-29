import { type Context, Hono } from 'hono'
import { requireAuth } from '../auth/middleware'
import { validateJson } from '../http/validateJson'
import { defaultRoundSql, roundRuleBinds } from '../matches/defaultRound'
import { preseasonPendingSql } from '../competitions/preseason'
import { isMatchLocked, lockedSql } from '../matches/locking'
import { matchGoesToPenalties, parsePenaltyPhases } from '../matches/penalties'
import { isKnockoutPhase, orderByRound, roundLabel } from '../matches/rounds'
import { resolveSingleMatchClassified, resolveTwoLegClassified } from '../matches/scoring'
import {
  fetchTieMatches,
  fetchTiesByCompetition,
  indexTies,
  type TieInfo,
  type TieMatch,
  type TieRole,
} from '../matches/ties'
import { hashUserId, logEvent, logRequestPerf } from '../observability'
import { enforceDailyWriteBudget } from '../security/limits'
import type { AppContext } from '../types'
import {
  getGroupMembershipTimed,
  isPilotBlockedForCaller,
  memberDisplaySql,
} from '../groups/membership'
import { LOCKED_ERROR, singleRefusalResponse } from './refusedWrites'
import { notBannedSql } from '../groups/ranking'
import {
  type PlannedPick,
  bulkWriteResult,
  guardedUpsertParams,
  prepareGuardedUpsert,
} from './guardedUpsert'
import { handleImportPost, importJsonValidator } from './importHttp'
import { doubleMatchRouter } from './doubleMatch'
import { fetchImportSources } from './importPredictions'
import { fetchOpenPickers, indexOpenPickers } from './openPickers'
import { type Leg1ScorePair, resolvePenaltyPick } from './penaltyPick'
import { handleReplicatePost, replicateJsonValidator } from './replicate'
import { MAX_SCORE } from './scores'
import {
  type BulkPredictionBody,
  type ExpectedPrediction,
  bulkPredictionSchema,
  mapBulkPredictionError,
  mapPutPredictionError,
  putPredictionSchema,
} from './writeSchemas'

export { MAX_SCORE }

type GroupMember = {
  membership: { role: string; predictions_import_completed: number }
  membershipMs: number
}

/**
 * Abertura dos handlers de um grupo: grupo piloto fechado responde 404 e quem
 * não é membro responde 403, nessa ordem. Devolve a resposta de erro ou a
 * membresia do usuário com o tempo da consulta.
 */
async function requireGroupMember(
  c: Context<AppContext>,
  db: D1Database,
  groupId: string,
): Promise<GroupMember | Response> {
  const { membership, membershipMs } = await getGroupMembershipTimed(db, groupId, c.get('userId'))
  if (await isPilotBlockedForCaller(c, db, groupId, membership)) {
    return c.json({ error: 'Grupo não encontrado' }, 404)
  }
  if (!membership) {
    return c.json({ error: 'Acesso negado' }, 403)
  }
  return { membership, membershipMs }
}

type BulkMatchInfo = {
  id: string
  competition_id: string
  home_team_id: string
  away_team_id: string
  start_time: string
  status?: string
  postponed: number
  locked_at?: string | null
  phase: string | null
  leg: 1 | 2 | null
  penalty_phases: string
}

type BulkPick = {
  expected?: ExpectedPrediction
  home: number
  away: number
  rawPenaltyWinner?: unknown
}

type BulkTieContext = {
  roleByMatch: Map<string, TieRole>
  leg1ScoreByMatch: Map<string, Leg1ScorePair>
}

/**
 * Colunas do jogo que as listagens selecionam só para montar o confronto. Saem
 * da resposta em `attachPredictedClassifiedToRows`.
 */
const TIE_ROW_COLUMNS = `m.competition_id AS tie_competition_id,
      m.start_time AS tie_start_time,
      m.phase AS tie_phase,
      m.leg AS tie_leg,
      m.home_team_id AS tie_home_team_id,
      m.away_team_id AS tie_away_team_id`

type PredictionRow = Record<string, unknown>

function hasPrediction(row: PredictionRow): boolean {
  return (
    typeof row.predicted_home_score === 'number' && typeof row.predicted_away_score === 'number'
  )
}

function fetchRowTies(
  db: D1Database,
  rows: PredictionRow[],
): Promise<Map<string, TieInfo<TieMatch>>> {
  return fetchTiesByCompetition(
    db,
    rows.filter(hasPrediction).map((r) => ({
      competitionId: r.tie_competition_id as string,
      phase: r.tie_phase as string | null,
    })),
  )
}

/**
 * Palpites de ida de um usuário, indexados pelo id do jogo. Com `lockedNow`, só
 * devolve palpites de jogos travados (anti-cópia, ver locking.ts).
 */
async function fetchLeg1Predictions(
  db: D1Database,
  groupId: string,
  userId: string,
  leg1Ids: string[],
  lockedNow?: string,
): Promise<Map<string, Leg1ScorePair>> {
  const leg1Map = new Map<string, Leg1ScorePair>()
  if (leg1Ids.length === 0) return leg1Map

  const lockedFilter = lockedNow ? ` AND ${lockedSql()}` : ''
  const params: string[] = [groupId, userId, JSON.stringify(leg1Ids)]
  if (lockedNow) params.push(lockedNow)

  const { results } = await db
    .prepare(
      `SELECT p.match_id, p.predicted_home_score, p.predicted_away_score
       FROM predictions p
       JOIN matches m ON m.id = p.match_id
       WHERE p.group_id = ? AND p.user_id = ?
         AND p.match_id IN (SELECT value FROM json_each(?))${lockedFilter}`,
    )
    .bind(...params)
    .all<{ match_id: string; predicted_home_score: number; predicted_away_score: number }>()

  for (const r of results) {
    leg1Map.set(r.match_id, {
      homeScore: r.predicted_home_score,
      awayScore: r.predicted_away_score,
    })
  }
  return leg1Map
}

/**
 * Palpites de ida de um único usuário para as voltas com palpite nas linhas.
 * Aproveita a ida que já está nas linhas e só consulta o banco para as que
 * faltam. Quando quem pede não é o dono, `lockedNow` restringe a idas travadas.
 */
async function fetchSingleUserLeg1Map(
  db: D1Database,
  groupId: string,
  userId: string,
  rows: PredictionRow[],
  ties: Map<string, TieInfo<TieMatch>>,
  lockedNow?: string,
): Promise<Map<string, Leg1ScorePair>> {
  const leg1Ids = new Set<string>()
  for (const r of rows) {
    if (!hasPrediction(r)) continue
    const tie = ties.get(r.match_id as string)
    if (tie?.role === 'leg2' && tie.partner) leg1Ids.add(tie.partner.id)
  }

  const leg1Map = new Map<string, Leg1ScorePair>()
  if (leg1Ids.size === 0) return leg1Map

  const rowMatchIds = new Set<string>()
  for (const r of rows) {
    const matchId = r.match_id as string
    rowMatchIds.add(matchId)
    if (leg1Ids.has(matchId) && hasPrediction(r)) {
      leg1Map.set(matchId, {
        homeScore: r.predicted_home_score as number,
        awayScore: r.predicted_away_score as number,
      })
    }
  }

  const missing = Array.from(leg1Ids).filter((id) => !rowMatchIds.has(id))
  const fetched = await fetchLeg1Predictions(db, groupId, userId, missing, lockedNow)
  for (const [matchId, score] of fetched) leg1Map.set(matchId, score)
  return leg1Map
}

/**
 * Classificado previsto ('home' ou 'away' do jogo da linha). Só existe no jogo
 * decisivo de mata-mata: na volta, pela soma com o palpite da ida; no jogo único,
 * pelo próprio placar. Empate sem vencedor de pênaltis previsto devolve null.
 */
function computePredictedClassified(
  row: PredictionRow,
  tie: TieInfo<TieMatch> | undefined,
  leg1Score: Leg1ScorePair | null,
): 'home' | 'away' | null {
  if (!hasPrediction(row) || !isKnockoutPhase(row.tie_phase as string | null)) return null
  const home = row.predicted_home_score as number
  const away = row.predicted_away_score as number
  const penaltyWinner = (row.predicted_penalty_winner as 'home' | 'away' | null) ?? null
  const role: TieRole = tie?.role ?? 'single'

  if (role === 'leg1') return null
  if (role === 'leg2') {
    if (!leg1Score) return null
    return resolveTwoLegClassified(leg1Score, { homeScore: home, awayScore: away, penaltyWinner })
  }
  return resolveSingleMatchClassified(home, away, penaltyWinner)
}

/**
 * Acrescenta `classified_points` e `predicted_classified` a cada linha e tira as
 * colunas `tie_*`. `leg1Of` devolve o palpite da ida da linha, dado o id da ida.
 */
function attachPredictedClassifiedToRows(
  rows: PredictionRow[],
  ties: Map<string, TieInfo<TieMatch>>,
  leg1Of: (row: PredictionRow, leg1MatchId: string) => Leg1ScorePair | null,
): PredictionRow[] {
  return rows.map((row) => {
    const {
      tie_competition_id: _competitionId,
      tie_start_time: _startTime,
      tie_phase: _phase,
      tie_leg: _leg,
      tie_home_team_id: _homeTeamId,
      tie_away_team_id: _awayTeamId,
      ...rest
    } = row
    const tie = ties.get(row.match_id as string)
    const leg1Score = tie?.role === 'leg2' && tie.partner ? leg1Of(row, tie.partner.id) : null
    return {
      ...rest,
      classified_points: hasPrediction(row) ? (row.classified_points ?? 0) : null,
      predicted_classified: computePredictedClassified(row, tie, leg1Score),
    }
  })
}

async function resolveMatchTieForWrite(
  db: D1Database,
  groupId: string,
  userId: string,
  match: TieMatch,
): Promise<{ role: TieRole; leg1Score: Leg1ScorePair | null }> {
  if (!isKnockoutPhase(match.phase)) return { role: 'single', leg1Score: null }
  const tieMatches = await fetchTieMatches(db, match.competition_id, [match.phase])
  const tie = indexTies(tieMatches).get(match.id)
  const role: TieRole = tie?.role ?? 'single'
  if (role !== 'leg2' || !tie?.partner) return { role, leg1Score: null }
  const leg1Map = await fetchLeg1Predictions(db, groupId, userId, [tie.partner.id])
  return { role, leg1Score: leg1Map.get(tie.partner.id) ?? null }
}

const router = new Hono<AppContext>()

/**
 * GET /predictions?group_id=xxx[&match_id=xxx]
 *
 * Returns predictions of the authenticated user in a group.
 * Optionally scoped to a single match.
 *
 * The `locked` field indicates whether the prediction can still be edited
 * (derived from match.start_time at runtime — ADR-004).
 *
 * `predicted_classified` é o classificado ('home' ou 'away') que o palpite prevê
 * no jogo decisivo de um confronto de mata-mata (null nos demais jogos), e
 * `classified_points` os pontos de classificado já creditados.
 *
 * Sem `match_id`, `import_sources` lista, por grupo do mesmo campeonato em que o
 * usuário também é membro, os jogos ainda abertos que ele já palpitou lá, exceto
 * grupos só vencedor quando este grupo pontua placar exato. O front cruza com os
 * palpites deste grupo para oferecer importação só quando há palpite faltando. O
 * marcador `import_completed` sozinho fica velho quando a rodada vira.
 *
 * Response:
 * {
 *   predictions: [
 *     {
 *       id, match_id, predicted_home_score, predicted_away_score,
 *       points_awarded, classified_points, predicted_classified,
 *       locked, created_at, updated_at
 *     }
 *   ]
 * }
 */
router.get('/', requireAuth, async (c) => {
  const startedAt = Date.now()
  const userId = c.get('userId')
  const groupId = c.req.query('group_id')
  const matchId = c.req.query('match_id')

  if (!groupId) {
    return c.json({ error: 'group_id é obrigatório' }, 400)
  }

  const db = c.env.DB

  const member = await requireGroupMember(c, db, groupId)
  if (member instanceof Response) return member
  const { membership, membershipMs } = member

  const now = new Date().toISOString()

  let query = `
    SELECT
      p.id,
      p.match_id,
      p.predicted_home_score,
      p.predicted_away_score,
      p.predicted_penalty_winner,
      p.points_awarded,
      p.penalty_points,
      p.classified_points,
      p.multiplier,
      p.created_at,
      p.updated_at, p.revision, p.needs_review,
      ${TIE_ROW_COLUMNS},
      CASE WHEN ${lockedSql()} THEN 1 ELSE 0 END AS locked
    FROM predictions p
    JOIN matches m ON m.id = p.match_id
    WHERE p.user_id = ? AND p.group_id = ?
  `

  const params: (string | number)[] = [now, userId, groupId]

  if (matchId) {
    query += ` AND p.match_id = ?`
    params.push(matchId)
  }

  query += ` ORDER BY m.start_time ASC`

  const queryStartedAt = Date.now()
  const [result, importSources] = await Promise.all([
    db
      .prepare(query)
      .bind(...params)
      .all<PredictionRow>(),
    matchId ? null : fetchImportSources(db, userId, groupId, now),
  ])
  const ties = await fetchRowTies(db, result.results)
  const leg1Map = await fetchSingleUserLeg1Map(db, groupId, userId, result.results, ties)
  const queryMs = Date.now() - queryStartedAt

  const predictionsOut = attachPredictedClassifiedToRows(
    result.results,
    ties,
    (_row, leg1MatchId) => leg1Map.get(leg1MatchId) ?? null,
  )

  logRequestPerf(c.env.AE, 'GET /predictions', {
    status: 200,
    totalMs: Date.now() - startedAt,
    dbMs: membershipMs + queryMs,
    rows: predictionsOut.length,
    extra: {
      group_id: groupId,
      scoped_to_match: Boolean(matchId),
    },
  })

  return c.json({
    predictions: predictionsOut,
    import_completed: membership.predictions_import_completed === 1,
    ...(importSources ? { import_sources: importSources } : {}),
  })
})

/**
 * GET /predictions/user?group_id=xxx&user_id=xxx
 *
 * Returns the predictions of a specific group member for all matches that have
 * already started (locked). These picks are always public once a match is locked,
 * so any group member can view them. This is used by the leaderboard modal so a
 * viewer can see exactly which scores a user predicted to arrive at their ranking.
 * The target must still be a member: someone who left or was banned answers 404.
 *
 * Response:
 * {
 *   predictions: [
 *     {
 *       match_id,
 *       predicted_home_score, predicted_away_score,
 *       points_awarded, classified_points, predicted_classified,
 *       match_status, match_start_time,
 *       home_score, away_score,
 *       round,
 *       home_team_name, home_team_short_name, home_team_logo,
 *       away_team_name, away_team_short_name, away_team_logo
 *     }
 *   ]
 * }
 */
router.get('/user', requireAuth, async (c) => {
  const startedAt = Date.now()
  const requesterId = c.get('userId')
  const groupId = c.req.query('group_id')
  const targetUserId = c.req.query('user_id')

  if (!groupId || !targetUserId) {
    return c.json({ error: 'group_id e user_id são obrigatórios' }, 400)
  }

  const db = c.env.DB

  const [member, target] = await Promise.all([
    requireGroupMember(c, db, groupId),
    getGroupMembershipTimed(db, groupId, targetUserId),
  ])
  if (member instanceof Response) return member
  const { membershipMs } = member

  // Quem saiu ou foi removido do grupo deixa de ter palpites consultáveis, como no feed.
  if (!target.membership) {
    return c.json({ error: 'Membro não encontrado no grupo' }, 404)
  }

  const now = new Date().toISOString()

  const queryStartedAt = Date.now()
  const batchResults = await db.batch([
    db
      .prepare(
        `SELECT
           m.id AS match_id,
           p.predicted_home_score,
           p.predicted_away_score,
           p.predicted_penalty_winner,
           p.points_awarded,
           p.penalty_points,
           p.classified_points,
           p.multiplier,
           m.status AS match_status,
           m.start_time AS match_start_time,
           m.home_score,
           m.away_score,
           m.penalty_winner,
           m.home_penalty_goals,
           m.away_penalty_goals,
           m.round,
           m.group_name,
           ht.name AS home_team_name,
           ht.short_name AS home_team_short_name,
           ht.logo_url AS home_team_logo,
           at.name AS away_team_name,
           at.short_name AS away_team_short_name,
           at.logo_url AS away_team_logo,
           ${TIE_ROW_COLUMNS}
         FROM matches m
         JOIN groups g ON g.competition_id = m.competition_id AND g.id = ?
         JOIN teams ht ON ht.id = m.home_team_id
         JOIN teams at ON at.id = m.away_team_id
         LEFT JOIN predictions p
           ON p.match_id = m.id AND p.group_id = ? AND p.user_id = ? AND ${lockedSql()}
         ORDER BY m.group_name ASC NULLS LAST, m.start_time ASC, m.rowid ASC`,
      )
      .bind(groupId, groupId, targetUserId, now),
    db
      .prepare(defaultRoundSql('(SELECT competition_id FROM groups WHERE id = ?)'))
      .bind(...roundRuleBinds(now), groupId),
    db
      .prepare(
        `SELECT round FROM matches
         WHERE competition_id = (SELECT competition_id FROM groups WHERE id = ?)
         ORDER BY start_time DESC
         LIMIT 1`,
      )
      .bind(groupId),
  ])
  const predictions = batchResults[0].results as PredictionRow[]
  // O palpite da ida segue o mesmo filtro anti-cópia: para outro usuário, só idas travadas.
  const ties = await fetchRowTies(db, predictions)
  const leg1Map = await fetchSingleUserLeg1Map(
    db,
    groupId,
    targetUserId,
    predictions,
    ties,
    targetUserId === requesterId ? undefined : now,
  )
  const queryMs = Date.now() - queryStartedAt

  const activeRound = (batchResults[1].results as { round?: string }[])[0]?.round
  const lastRound = (batchResults[2].results as { round?: string }[])[0]?.round
  const defaultRound: string | null = activeRound ?? lastRound ?? null

  const enriched = attachPredictedClassifiedToRows(
    predictions.map((p) => ({ ...p, phase: p.tie_phase })),
    ties,
    (_row, leg1MatchId) => leg1Map.get(leg1MatchId) ?? null,
  )

  type RawPrediction = Record<string, unknown> & {
    round: string
    phase: string | null
    match_start_time: string
  }
  const ordered = orderByRound(
    (enriched as RawPrediction[]).map((p) => ({ ...p, start_time: p.match_start_time })),
  )
  const predictionsWithLabel = ordered.map(({ start_time: _start, phase, ...p }) => ({
    ...p,
    round_label: roundLabel(p.round),
    is_knockout: isKnockoutPhase(phase),
  }))

  logRequestPerf(c.env.AE, 'GET /predictions/user', {
    status: 200,
    totalMs: Date.now() - startedAt,
    dbMs: membershipMs + target.membershipMs + queryMs,
    rows: predictions.length,
    extra: { group_id: groupId, target_user_id: targetUserId },
  })

  return c.json({
    predictions: predictionsWithLabel,
    default_round: defaultRound,
  })
})

/**
 * GET /predictions/group?group_id=xxx
 *
 * Returns the predictions of ALL members of a group — for the social/tracking
 * view ("Palpites do grupo").
 *
 * Hidden groups reveal another member's prediction only once the match is locked.
 * The requester can always see and edit their own unlocked prediction.
 * Only current members' picks are listed: picks of someone who left or was removed
 * stay in the database but leave the feed, like the roster.
 *
 * The `locked` field is derived from match.start_time at runtime (ADR-004).
 *
 * `open_pickers` lista, por jogo ainda aberto, os ids dos membros que já palpitaram.
 * Só presença, sem placar, nos dois modos de visibilidade (ver openPickers.ts). Jogo
 * aberto sem nenhum palpite fica fora do objeto.
 *
 * Response:
 * {
 *   self_user_id: string,
 *   members: [{ user_id, display }],
 *   predictions: [
 *     {
 *       match_id, user_id, user_display,
 *       predicted_home_score, predicted_away_score, points_awarded,
 *       classified_points, predicted_classified, locked
 *     }
 *   ],
 *   open_pickers: { [match_id]: user_id[] }
 * }
 */
const DEFAULT_GROUP_ROUND_SENTINEL = 'default'

async function fetchGroupLeg1Predictions(
  db: D1Database,
  groupId: string,
  leg1Ids: string[],
  isPublic: boolean,
  userId: string,
  now: string,
): Promise<Map<string, Leg1ScorePair>> {
  const leg1Map = new Map<string, Leg1ScorePair>()
  if (leg1Ids.length === 0) return leg1Map

  const visibilityFilter = isPublic
    ? ''
    : `
             AND (
               ${lockedSql()}
               OR pr.user_id = ?
             )`
  const { results } = await db
    .prepare(
      `SELECT pr.user_id, pr.match_id, pr.predicted_home_score, pr.predicted_away_score
       FROM predictions pr
       JOIN group_members gm ON gm.group_id = pr.group_id AND gm.user_id = pr.user_id
       JOIN matches m ON m.id = pr.match_id
       WHERE pr.group_id = ?
         AND pr.match_id IN (SELECT value FROM json_each(?))
         AND ${notBannedSql('pr')}${visibilityFilter}`,
    )
    .bind(groupId, JSON.stringify(leg1Ids), ...(isPublic ? [] : [now, userId]))
    .all<{
      user_id: string
      match_id: string
      predicted_home_score: number
      predicted_away_score: number
    }>()

  for (const r of results) {
    leg1Map.set(`${r.user_id}:${r.match_id}`, {
      homeScore: r.predicted_home_score,
      awayScore: r.predicted_away_score,
    })
  }
  return leg1Map
}

router.get('/group', requireAuth, async (c) => {
  const startedAt = Date.now()
  const userId = c.get('userId')
  const groupId = c.req.query('group_id')
  const rawRound = c.req.query('round')
  const hasRoundFilter = rawRound !== undefined && rawRound !== ''

  if (!groupId) {
    return c.json({ error: 'group_id é obrigatório' }, 400)
  }

  const db = c.env.DB

  const member = await requireGroupMember(c, db, groupId)
  if (member instanceof Response) return member
  const { membershipMs } = member

  // Visibility mode is set at group creation and immutable (migration 0008).
  // 'public' shows everyone's picks in real time; 'hidden' applies the anti-copy rule.
  const groupConfig = await db
    .prepare(
      `SELECT predictions_visibility, competition_id FROM groups WHERE id = ? AND deleted_at IS NULL`,
    )
    .bind(groupId)
    .first<{ predictions_visibility: string; competition_id: string }>()

  if (!groupConfig) {
    return c.json({ error: 'Grupo não encontrado' }, 404)
  }

  const isPublic = groupConfig.predictions_visibility === 'public'

  const now = new Date().toISOString()

  const membersStmt = db
    .prepare(
      `SELECT u.id AS user_id, ${memberDisplaySql()} AS display
       FROM group_members gm
       JOIN users u ON u.id = gm.user_id
       LEFT JOIN profiles p ON p.user_id = u.id
       WHERE gm.group_id = ?
         AND ${notBannedSql('gm')}
       ORDER BY display ASC`,
    )
    .bind(groupId)

  let membersRows: { user_id: string; display: string }[]
  let resolvedRound: string | null | undefined
  let membersMs = 0

  if (hasRoundFilter && rawRound === DEFAULT_GROUP_ROUND_SENTINEL) {
    const batchStartedAt = Date.now()
    const batchResults = await db.batch([
      membersStmt,
      db
        .prepare(defaultRoundSql('?'))
        .bind(...roundRuleBinds(now), groupConfig.competition_id),
      db
        .prepare(
          `SELECT round FROM matches
           WHERE competition_id = ?
           ORDER BY start_time DESC
           LIMIT 1`,
        )
        .bind(groupConfig.competition_id),
    ])
    membersMs = Date.now() - batchStartedAt
    membersRows = batchResults[0].results as { user_id: string; display: string }[]
    const activeRound = (batchResults[1].results as { round?: string }[])[0]?.round
    const lastRound = (batchResults[2].results as { round?: string }[])[0]?.round
    resolvedRound = activeRound ?? lastRound ?? null

    if (resolvedRound === null) {
      logRequestPerf(c.env.AE, 'GET /predictions/group', {
        status: 200,
        totalMs: Date.now() - startedAt,
        dbMs: membershipMs + membersMs,
        rows: 0,
        extra: {
          group_id: groupId,
          members: membersRows.length,
          visibility: groupConfig.predictions_visibility,
          round: null,
        },
      })
      return c.json({
        self_user_id: userId,
        round: null,
        members: membersRows,
        predictions: [],
        open_pickers: {},
      })
    }
  } else {
    resolvedRound = hasRoundFilter ? rawRound : undefined
    const membersStartedAt = Date.now()
    const membersResult = await membersStmt.all<{ user_id: string; display: string }>()
    membersMs = Date.now() - membersStartedAt
    membersRows = membersResult.results
  }

  const predictionsStartedAt = Date.now()
  // Grupo público mostra todos os palpites em tempo real, sem filtro anti-cópia. No
  // oculto, o palpite de outro membro só aparece com o jogo travado; o próprio, sempre.
  const visibilityFilter = isPublic
    ? ''
    : `
             AND (
               ${lockedSql()}
               OR pr.user_id = ?
             )`
  const predictionsQuery =
    resolvedRound !== undefined
      ? db
          .prepare(
            `SELECT
               pr.match_id,
               pr.user_id,
               ${memberDisplaySql()} AS user_display,
               pr.predicted_home_score,
               pr.predicted_away_score,
               pr.predicted_penalty_winner,
               pr.points_awarded,
               pr.penalty_points,
               pr.classified_points,
               pr.multiplier,
               ${TIE_ROW_COLUMNS},
               CASE WHEN ${lockedSql()} THEN 1 ELSE 0 END AS locked
             FROM matches m
             CROSS JOIN predictions pr ON pr.group_id = ? AND pr.match_id = m.id
             JOIN group_members gm ON gm.group_id = pr.group_id AND gm.user_id = pr.user_id
             JOIN users u ON u.id = pr.user_id
             LEFT JOIN profiles p ON p.user_id = pr.user_id
             WHERE m.competition_id = ?
               AND m.round = ?
               AND ${notBannedSql('pr')}${visibilityFilter}
             ORDER BY m.start_time ASC, user_display ASC`,
          )
          .bind(
            now,
            groupId,
            groupConfig.competition_id,
            resolvedRound,
            ...(isPublic ? [] : [now, userId]),
          )
          .all<PredictionRow>()
      : db
          .prepare(
            `SELECT
               pr.match_id,
               pr.user_id,
               ${memberDisplaySql()} AS user_display,
               pr.predicted_home_score,
               pr.predicted_away_score,
               pr.predicted_penalty_winner,
               pr.points_awarded,
               pr.penalty_points,
               pr.classified_points,
               pr.multiplier,
               ${TIE_ROW_COLUMNS},
               CASE WHEN ${lockedSql()} THEN 1 ELSE 0 END AS locked
             FROM predictions pr
             JOIN group_members gm ON gm.group_id = pr.group_id AND gm.user_id = pr.user_id
             JOIN users u ON u.id = pr.user_id
             LEFT JOIN profiles p ON p.user_id = pr.user_id
             JOIN matches m ON m.id = pr.match_id
             WHERE pr.group_id = ?
               AND ${notBannedSql('pr')}${visibilityFilter}
             ORDER BY m.start_time ASC, user_display ASC`,
          )
          .bind(now, groupId, ...(isPublic ? [] : [now, userId]))
          .all<PredictionRow>()
  const [predictionsResult, hiddenGroupPickers] = await Promise.all([
    predictionsQuery,
    isPublic
      ? null
      : fetchOpenPickers(db, groupId, groupConfig.competition_id, now, resolvedRound ?? undefined),
  ])
  const openPickers =
    hiddenGroupPickers ??
    indexOpenPickers(
      predictionsResult.results.filter((r) => r.locked === 0) as {
        match_id: string
        user_id: string
      }[],
    )
  const ties = await fetchRowTies(db, predictionsResult.results)

  // A busca complementar da ida usa o mesmo filtro de visibilidade para não vazar ida aberta.
  const leg1ByUserMatch = new Map<string, Leg1ScorePair>()
  const rowMatchIds = new Set<string>()
  for (const r of predictionsResult.results) {
    if (!hasPrediction(r)) continue
    rowMatchIds.add(r.match_id as string)
    leg1ByUserMatch.set(`${r.user_id}:${r.match_id}`, {
      homeScore: r.predicted_home_score as number,
      awayScore: r.predicted_away_score as number,
    })
  }
  if (resolvedRound !== undefined && ties.size > 0) {
    const missingLeg1Ids = new Set<string>()
    for (const r of predictionsResult.results) {
      if (!hasPrediction(r)) continue
      const tie = ties.get(r.match_id as string)
      if (tie?.role === 'leg2' && tie.partner && !rowMatchIds.has(tie.partner.id)) {
        missingLeg1Ids.add(tie.partner.id)
      }
    }
    if (missingLeg1Ids.size > 0) {
      const externalLeg1 = await fetchGroupLeg1Predictions(
        db,
        groupId,
        Array.from(missingLeg1Ids),
        isPublic,
        userId,
        now,
      )
      for (const [key, score] of externalLeg1) leg1ByUserMatch.set(key, score)
    }
  }
  const predictionsMs = Date.now() - predictionsStartedAt

  const predictionsOut = attachPredictedClassifiedToRows(
    predictionsResult.results,
    ties,
    (row, leg1MatchId) => leg1ByUserMatch.get(`${row.user_id}:${leg1MatchId}`) ?? null,
  )

  logRequestPerf(c.env.AE, 'GET /predictions/group', {
    status: 200,
    totalMs: Date.now() - startedAt,
    dbMs: membershipMs + membersMs + predictionsMs,
    rows: predictionsOut.length,
    extra: {
      group_id: groupId,
      members: membersRows.length,
      visibility: groupConfig.predictions_visibility,
      ...(hasRoundFilter ? { round: resolvedRound ?? null } : {}),
    },
  })

  return c.json({
    self_user_id: userId,
    ...(hasRoundFilter ? { round: resolvedRound ?? null } : {}),
    members: membersRows,
    predictions: predictionsOut,
    open_pickers: openPickers,
  })
})

/**
 * PUT /predictions
 *
 * Create or update a prediction (upsert by user_id + group_id + match_id).
 *
 * Prediction locking rules (ADR-004):
 *   - Predictions can be submitted or edited freely BEFORE match.start_time
 *   - Once match.start_time is reached, predictions are LOCKED — no edits allowed
 *   - If a match is rescheduled before it starts, the lock follows the new start_time
 *   - Jogo adiado (`postponed = 1`) que não começou NÃO trava, mesmo com start_time no passado
 *   - Jogo que o sync viu iniciado (`locked_at`) fica travado para sempre
 *   - A escrita confere a trava de novo no próprio comando, com o relógio do banco
 *     (`prepareGuardedUpsert`). Se o jogo travou depois da leitura, nada é gravado e a
 *     resposta é 422
 *
 * Body: { group_id, match_id, predicted_home_score, predicted_away_score, predicted_penalty_winner? }
 *
 * Vencedor dos pênaltis: ver `resolvePenaltyPick`. Na volta de um confronto, o
 * pick também é gravado quando o agregado previsto empata.
 *
 * Errors:
 *   400 — missing/invalid fields
 *   403 — user not in group
 *   404 — match not found in group's competition
 *   422 — prediction locked (match already started)
 */
router.put(
  '/',
  requireAuth,
  validateJson(putPredictionSchema, mapPutPredictionError),
  async (c) => {
    const userId = c.get('userId')
    const {
      expected,
      group_id,
      match_id,
      predicted_home_score,
      predicted_away_score,
      predicted_penalty_winner,
    } = c.req.valid('json')

    const db = c.env.DB

    const member = await requireGroupMember(c, db, group_id)
    if (member instanceof Response) return member

    // Verify match belongs to the group's competition. Also pull the penalty gate
    // (phase + competition.penalty_phases) so we can validate the shootout pick, and
    // the tie fields (teams, leg) to find the other leg of a knockout tie.
    const match = await db
      .prepare(
        `SELECT m.id, m.competition_id, m.home_team_id, m.away_team_id, m.start_time, m.status,
              m.postponed, m.locked_at, m.round, m.phase, m.leg, c.penalty_phases
       FROM matches m
       JOIN groups g ON g.competition_id = m.competition_id
       JOIN competitions c ON c.id = m.competition_id
       WHERE m.id = ? AND g.id = ? AND NOT (${preseasonPendingSql})`,
      )
      .bind(match_id, group_id)
      .first<{
        id: string
        competition_id: string
        home_team_id: string
        away_team_id: string
        start_time: string
        status: string
        postponed: number
        locked_at: string | null
        round: string
        phase: string | null
        leg: 1 | 2 | null
        penalty_phases: string
      }>()

    if (!match) {
      return c.json({ error: 'Jogo não encontrado nesta competição' }, 404)
    }

    const now = new Date().toISOString()
    if (isMatchLocked(match, now)) {
      return c.json(LOCKED_ERROR, 422)
    }

    // Penalty pick: required only for a draw in an eligible (competition, phase),
    // except on a leg 1. On a leg 2 it is also kept when the predicted aggregate
    // ties. Otherwise it's nulled out, so we never persist a stale one.
    const eligible = matchGoesToPenalties(parsePenaltyPhases(match.penalty_phases), match.phase)
    const { role, leg1Score } = await resolveMatchTieForWrite(db, group_id, userId, match)
    const penalty = resolvePenaltyPick({
      eligible,
      role,
      home: predicted_home_score,
      away: predicted_away_score,
      rawPenaltyWinner: predicted_penalty_winner,
      leg1Score,
    })
    if (!penalty.ok) {
      return c.json(
        {
          error:
            'predicted_penalty_winner é obrigatório (home ou away) num palpite de empate decidido nos pênaltis',
        },
        400,
      )
    }
    const penaltyWinner = penalty.value

    const written = await prepareGuardedUpsert(db)
      .bind(
        ...guardedUpsertParams({
          userId,
          expected,
          groupId: group_id,
          matchId: match_id,
          home: predicted_home_score,
          away: predicted_away_score,
          penaltyWinner,
          now,
        }),
      )
      .run()
    if (written.meta.changes === 0) {
      return singleRefusalResponse(c, userId, group_id, {
        id: match_id,
        expected,
        home: predicted_home_score,
        away: predicted_away_score,
        penalty: penaltyWinner,
      })
    }

    logEvent(c.env.AE, 'prediction_saved', {
      blobs: [group_id, match.round, await hashUserId(userId), 'single', match.competition_id],
      doubles: [1],
    })

    return c.json({ ok: true })
  },
)

/**
 * Papel no confronto de cada jogo do payload e, para cada volta, o palpite da
 * ida. A ida do payload só vale se for gravada nesta requisição (não travada);
 * senão vale a ida gravada no banco.
 */
async function fetchBulkTieContext(
  db: D1Database,
  groupId: string,
  userId: string,
  byMatch: Map<string, BulkPick>,
  matchInfo: Map<string, BulkMatchInfo>,
  now: string,
): Promise<BulkTieContext> {
  const roleByMatch = new Map<string, TieRole>()
  const leg1ScoreByMatch = new Map<string, Leg1ScorePair>()

  const ties = await fetchTiesByCompetition(
    db,
    Array.from(matchInfo.values(), (info) => ({
      competitionId: info.competition_id,
      phase: info.phase,
    })),
  )
  if (ties.size === 0) return { roleByMatch, leg1ScoreByMatch }

  const leg1IdByLeg2 = new Map<string, string>()
  const leg1IdsFromDb = new Set<string>()
  for (const matchId of byMatch.keys()) {
    const tie = ties.get(matchId)
    if (!tie) continue
    roleByMatch.set(matchId, tie.role)
    if (tie.role !== 'leg2' || !tie.partner) continue

    const leg1Id = tie.partner.id
    leg1IdByLeg2.set(matchId, leg1Id)
    const leg1Info = matchInfo.get(leg1Id)
    const leg1Pick = byMatch.get(leg1Id)
    if (leg1Pick && leg1Info && !isMatchLocked(leg1Info, now)) {
      leg1ScoreByMatch.set(matchId, { homeScore: leg1Pick.home, awayScore: leg1Pick.away })
    } else {
      leg1IdsFromDb.add(leg1Id)
    }
  }

  const stored = await fetchLeg1Predictions(db, groupId, userId, Array.from(leg1IdsFromDb))
  for (const [leg2Id, leg1Id] of leg1IdByLeg2) {
    if (leg1ScoreByMatch.has(leg2Id)) continue
    const score = stored.get(leg1Id)
    if (score) leg1ScoreByMatch.set(leg2Id, score)
  }

  return { roleByMatch, leg1ScoreByMatch }
}

function buildBulkPutStatements(
  db: D1Database,
  userId: string,
  groupId: string,
  byMatch: Map<string, BulkPick>,
  matchInfo: Map<string, BulkMatchInfo>,
  tieContext: BulkTieContext,
  now: string,
) {
  const saved: string[] = []
  const locked: string[] = []
  const notFound: string[] = []
  const invalidPenalty: string[] = []
  const statements: D1PreparedStatement[] = []

  const penaltyPhasesCache = new Map<string, string[]>()

  const picks: PlannedPick[] = []
  const insertStmt = prepareGuardedUpsert(db)

  for (const [matchId, matchData] of byMatch.entries()) {
    const info = matchInfo.get(matchId)
    if (!info) {
      notFound.push(matchId)
      continue
    }

    if (isMatchLocked(info, now)) {
      locked.push(matchId)
      continue
    }

    const { home, away, rawPenaltyWinner } = matchData

    // Same penalty validation as PUT /: required for a draw in an eligible phase
    // (except on a leg 1), kept on a leg 2 aggregate tie, nulled out otherwise.
    let parsedPhases = penaltyPhasesCache.get(info.penalty_phases)
    if (!parsedPhases) {
      parsedPhases = parsePenaltyPhases(info.penalty_phases)
      penaltyPhasesCache.set(info.penalty_phases, parsedPhases)
    }
    const eligible = matchGoesToPenalties(parsedPhases, info.phase)
    const penalty = resolvePenaltyPick({
      eligible,
      role: tieContext.roleByMatch.get(matchId) ?? 'single',
      home,
      away,
      rawPenaltyWinner,
      leg1Score: tieContext.leg1ScoreByMatch.get(matchId) ?? null,
    })
    if (!penalty.ok) {
      invalidPenalty.push(matchId)
      continue
    }
    const penaltyWinner = penalty.value

    statements.push(
      insertStmt.bind(
        ...guardedUpsertParams({
          userId,
          expected: matchData.expected,
          groupId,
          matchId,
          home,
          away,
          penaltyWinner,
          now,
        }),
      ),
    )
    picks.push({ id: matchId, expected: matchData.expected, home, away, penalty: penaltyWinner })
    saved.push(matchId)
  }

  return { saved, locked, notFound, invalidPenalty, statements, picks }
}

/**
 * PUT /predictions/bulk
 *
 * Create or update MANY predictions in one request (upsert by
 * user_id + group_id + match_id). Used by the "Salvar todos" action so the user
 * can submit every prediction of a round at once instead of one at a time.
 *
 * Each match is validated independently against the same rules as PUT /:
 *   - the match must belong to the group's competition
 *   - the prediction must not be locked (match.start_time not yet reached — ADR-004)
 *   - the penalty pick follows `resolvePenaltyPick`. On a leg 2, the leg 1 score
 *     comes from the payload when it is saved in the same request, or from the
 *     database otherwise (including when the payload's leg 1 is locked).
 * Matches that fail a check are skipped (not the whole request) and reported back
 * so the frontend can keep the rest. Valid upserts run in a single D1 batch.
 * Cada upsert confere a trava de novo no próprio comando, com o relógio do banco. O jogo
 * que travou depois da leitura altera zero linhas e passa de `saved` para `locked`.
 *
 * Body: { group_id, predictions: [{ match_id, predicted_home_score, predicted_away_score }] }
 *
 * Response: { ok: true, saved: string[], locked: string[], not_found: string[] }
 *
 * Errors:
 *   400 — missing/invalid fields
 *   403 — user not in group
 */
async function handleBulkPut(
  c: Context<AppContext, string, { out: { json: BulkPredictionBody } }>,
) {
  const userId = c.get('userId')
  const { group_id, predictions } = c.req.valid('json')

  const db = c.env.DB

  const member = await requireGroupMember(c, db, group_id)
  if (member instanceof Response) return member

  // Dedupe by match_id (last value wins) so the IN-clause and batch stay 1:1
  const byMatch = new Map<string, BulkPick>()
  for (const p of predictions) {
    byMatch.set(p.match_id, {
      home: p.predicted_home_score,
      away: p.predicted_away_score,
      expected: p.expected,
      rawPenaltyWinner: p.predicted_penalty_winner,
    })
  }
  const matchIds = Array.from(byMatch.keys())

  // Fetch all referenced matches that actually belong to the group's competition.
  // phase + competition.penalty_phases drive the per-match penalty gate; teams and
  // leg locate the other leg of a knockout tie.
  const matchRows = await db
    .prepare(
      `SELECT m.id, m.competition_id, m.home_team_id, m.away_team_id, m.start_time, m.status,
              m.postponed, m.locked_at, m.phase, m.leg, c.penalty_phases
       FROM matches m
       JOIN groups g ON g.competition_id = m.competition_id
       JOIN competitions c ON c.id = m.competition_id
       WHERE g.id = ? AND NOT (${preseasonPendingSql}) AND m.id IN (SELECT value FROM json_each(?))`,
    )
    .bind(group_id, JSON.stringify(matchIds))
    .all<BulkMatchInfo>()

  const matchInfo = new Map(matchRows.results.map((m) => [m.id, m]))
  const now = new Date().toISOString()
  const tieContext = await fetchBulkTieContext(db, group_id, userId, byMatch, matchInfo, now)

  const {
    saved: planned,
    picks,
    locked,
    notFound,
    invalidPenalty,
    statements,
  } = buildBulkPutStatements(db, userId, group_id, byMatch, matchInfo, tieContext, now)

  // Reject the whole request when any eligible draw is missing its shootout winner
  // — same rule as the singular endpoint, so the client can't silently lose a pick.
  if (invalidPenalty.length > 0) {
    return c.json(
      {
        error:
          'predicted_penalty_winner é obrigatório (home ou away) para palpites de empate decididos nos pênaltis',
        invalid_penalty: invalidPenalty,
      },
      400,
    )
  }

  let conflicts: string[] | undefined
  let saved = planned
  if (statements.length > 0) {
    const budgetError = await enforceDailyWriteBudget(c, statements.length)
    if (budgetError) return budgetError
    const written = await db.batch(statements)
    const result = await bulkWriteResult(db, userId, group_id, picks, written)
    saved = result.saved
    locked.push(...result.locked)
    conflicts = result.conflicts
    if (saved.length > 0) {
      logEvent(c.env.AE, 'prediction_saved', {
        blobs: [
          group_id,
          '',
          await hashUserId(userId),
          'bulk',
          matchInfo.get(saved[0])?.competition_id,
        ],
        doubles: [saved.length],
      })
    }
  }

  return c.json({
    ok: true,
    saved,
    locked,
    not_found: notFound,
    conflicts,
  })
}

router.put(
  '/bulk',
  requireAuth,
  validateJson(bulkPredictionSchema, mapBulkPredictionError),
  handleBulkPut,
)
router.post('/import', requireAuth, importJsonValidator, handleImportPost)
router.post('/replicate', requireAuth, replicateJsonValidator, handleReplicatePost)
router.route('/double', doubleMatchRouter)

export { router as predictionsRouter }
