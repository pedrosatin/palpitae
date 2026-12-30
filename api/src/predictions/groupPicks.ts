import type { Context } from 'hono'
import { memberDisplaySql } from '../groups/membership'
import { notBannedSql } from '../groups/ranking'
import { defaultRoundSql, roundRuleBinds } from '../matches/defaultRound'
import { lockedSql } from '../matches/locking'
import type { TieInfo, TieMatch } from '../matches/ties'
import { logRequestPerf } from '../observability'
import type { AppContext } from '../types'
import { fetchOpenPickers, indexOpenPickers } from './openPickers'
import type { Leg1ScorePair } from './penaltyPick'

const DEFAULT_GROUP_ROUND_SENTINEL = 'default'

export type GroupPredictionRow = Record<string, unknown>

export interface GroupPicksHelpers {
  tieRowColumns: string
  hasPrediction: (row: GroupPredictionRow) => boolean
  fetchRowTies: (db: D1Database, rows: GroupPredictionRow[]) => Promise<Map<string, TieInfo<TieMatch>>>
  attachPredictedClassifiedToRows: (
    rows: GroupPredictionRow[],
    ties: Map<string, TieInfo<TieMatch>>,
    leg1Of: (row: GroupPredictionRow, leg1MatchId: string) => Leg1ScorePair | null,
  ) => GroupPredictionRow[]
}

function visibilitySql(column: string, isPublic: boolean): string {
  if (isPublic) return ''
  return `
             AND (
               ${lockedSql()}
               OR ${column} = ?
             )`
}

export function buildGroupLeg1PredictionsSql(isPublic: boolean): string {
  const visibilityFilter = visibilitySql('gm.user_id', isPublic)
  return `SELECT pr.user_id, pr.match_id, pr.predicted_home_score, pr.predicted_away_score
       FROM (SELECT value AS match_id FROM json_each(?)) leg1
       CROSS JOIN matches m ON m.id = leg1.match_id
       CROSS JOIN group_members gm ON gm.group_id = ?
       CROSS JOIN predictions pr
         ON pr.user_id = gm.user_id AND pr.group_id = gm.group_id AND pr.match_id = m.id
       WHERE ${notBannedSql('gm')}${visibilityFilter}`
}

async function fetchGroupLeg1Predictions(opts: {
  db: D1Database
  groupId: string
  leg1Ids: string[]
  isPublic: boolean
  userId: string
  now: string
}): Promise<Map<string, Leg1ScorePair>> {
  const { db, groupId, leg1Ids, isPublic, userId, now } = opts
  const leg1Map = new Map<string, Leg1ScorePair>()
  if (leg1Ids.length === 0) return leg1Map

  const { results } = await db
    .prepare(buildGroupLeg1PredictionsSql(isPublic))
    .bind(JSON.stringify(leg1Ids), groupId, ...(isPublic ? [] : [now, userId]))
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

async function loadMembersAndRound(opts: {
  db: D1Database
  groupId: string
  competitionId: string
  rawRound: string | undefined
  now: string
}) {
  const { db, groupId, competitionId, rawRound, now } = opts
  const hasRoundFilter = rawRound !== undefined && rawRound !== ''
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

  const startedAt = Date.now()
  if (hasRoundFilter && rawRound === DEFAULT_GROUP_ROUND_SENTINEL) {
    const batchResults = await db.batch([
      membersStmt,
      db.prepare(defaultRoundSql('?')).bind(...roundRuleBinds(now), competitionId),
      db
        .prepare(
          `SELECT round FROM matches
           WHERE competition_id = ?
           ORDER BY start_time DESC
           LIMIT 1`,
        )
        .bind(competitionId),
    ])
    const activeRound = (batchResults[1].results as { round?: string }[])[0]?.round
    const lastRound = (batchResults[2].results as { round?: string }[])[0]?.round
    return {
      membersRows: batchResults[0].results as { user_id: string; display: string }[],
      resolvedRound: activeRound ?? lastRound ?? null,
      hasRoundFilter,
      membersMs: Date.now() - startedAt,
    }
  }

  const membersResult = await membersStmt.all<{ user_id: string; display: string }>()
  return {
    membersRows: membersResult.results,
    resolvedRound: hasRoundFilter ? rawRound : undefined,
    hasRoundFilter,
    membersMs: Date.now() - startedAt,
  }
}

export function buildGroupPredictionsRoundSql(isPublic: boolean, tieRowColumns: string): string {
  const roundVisibilityFilter = visibilitySql('gm.user_id', isPublic)
  return `SELECT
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
           ${tieRowColumns},
           CASE WHEN ${lockedSql()} THEN 1 ELSE 0 END AS locked
         FROM matches m
         CROSS JOIN group_members gm ON gm.group_id = ?
         CROSS JOIN predictions pr
           ON pr.user_id = gm.user_id AND pr.group_id = gm.group_id AND pr.match_id = m.id
         JOIN users u ON u.id = gm.user_id
         LEFT JOIN profiles p ON p.user_id = gm.user_id
         WHERE m.competition_id = ?
           AND m.round = ?
           AND ${notBannedSql('gm')}${roundVisibilityFilter}
         ORDER BY m.start_time ASC, user_display ASC`
}

function queryGroupPredictions(opts: {
  db: D1Database
  groupId: string
  competitionId: string
  resolvedRound: string | undefined
  isPublic: boolean
  userId: string
  now: string
  tieRowColumns: string
}) {
  const { db, groupId, competitionId, resolvedRound, isPublic, userId, now, tieRowColumns } = opts
  if (resolvedRound !== undefined) {
    return db
      .prepare(buildGroupPredictionsRoundSql(isPublic, tieRowColumns))
      .bind(now, groupId, competitionId, resolvedRound, ...(isPublic ? [] : [now, userId]))
      .all<GroupPredictionRow>()
  }

  const legacyVisibilityFilter = visibilitySql('pr.user_id', isPublic)
  return db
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
         ${tieRowColumns},
         CASE WHEN ${lockedSql()} THEN 1 ELSE 0 END AS locked
       FROM predictions pr
       JOIN group_members gm ON gm.group_id = pr.group_id AND gm.user_id = pr.user_id
       JOIN users u ON u.id = pr.user_id
       LEFT JOIN profiles p ON p.user_id = pr.user_id
       JOIN matches m ON m.id = pr.match_id
       WHERE pr.group_id = ?
         AND ${notBannedSql('pr')}${legacyVisibilityFilter}
       ORDER BY m.start_time ASC, user_display ASC`,
    )
    .bind(now, groupId, ...(isPublic ? [] : [now, userId]))
    .all<GroupPredictionRow>()
}

function collectMissingLeg1Ids(
  rows: GroupPredictionRow[],
  ties: Map<string, TieInfo<TieMatch>>,
  rowMatchIds: Set<string>,
  hasPrediction: (row: GroupPredictionRow) => boolean,
): string[] {
  const missing = new Set<string>()
  for (const r of rows) {
    if (!hasPrediction(r)) continue
    const tie = ties.get(r.match_id as string)
    if (tie?.role === 'leg2' && tie.partner && !rowMatchIds.has(tie.partner.id)) {
      missing.add(tie.partner.id)
    }
  }
  return Array.from(missing)
}

async function buildLeg1Lookup(opts: {
  db: D1Database
  groupId: string
  rows: GroupPredictionRow[]
  ties: Map<string, TieInfo<TieMatch>>
  hasRoundFilter: boolean
  isPublic: boolean
  userId: string
  now: string
  hasPrediction: (row: GroupPredictionRow) => boolean
}) {
  const { db, groupId, rows, ties, hasRoundFilter, isPublic, userId, now, hasPrediction } = opts
  const leg1ByUserMatch = new Map<string, Leg1ScorePair>()
  const rowMatchIds = new Set<string>()
  for (const r of rows) {
    if (!hasPrediction(r)) continue
    const matchId = r.match_id as string
    rowMatchIds.add(matchId)
    leg1ByUserMatch.set(`${r.user_id as string}:${matchId}`, {
      homeScore: r.predicted_home_score as number,
      awayScore: r.predicted_away_score as number,
    })
  }
  if (!hasRoundFilter || ties.size === 0) return leg1ByUserMatch

  const missingLeg1Ids = collectMissingLeg1Ids(rows, ties, rowMatchIds, hasPrediction)
  if (missingLeg1Ids.length > 0) {
    const externalLeg1 = await fetchGroupLeg1Predictions({
      db,
      groupId,
      leg1Ids: missingLeg1Ids,
      isPublic,
      userId,
      now,
    })
    for (const [key, score] of externalLeg1) leg1ByUserMatch.set(key, score)
  }
  return leg1ByUserMatch
}

export async function respondGroupPredictions(opts: {
  c: Context<AppContext>
  groupId: string
  membershipMs: number
  helpers: GroupPicksHelpers
}): Promise<Response> {
  const { c, groupId, membershipMs, helpers } = opts
  const startedAt = Date.now()
  const userId = c.get('userId')
  const rawRound = c.req.query('round')
  const db = c.env.DB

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

  const { membersRows, resolvedRound, hasRoundFilter, membersMs } = await loadMembersAndRound({
    db,
    groupId,
    competitionId: groupConfig.competition_id,
    rawRound,
    now,
  })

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

  const predictionsStartedAt = Date.now()
  const [predictionsResult, hiddenGroupPickers] = await Promise.all([
    queryGroupPredictions({
      db,
      groupId,
      competitionId: groupConfig.competition_id,
      resolvedRound,
      isPublic,
      userId,
      now,
      tieRowColumns: helpers.tieRowColumns,
    }),
    isPublic
      ? null
      : fetchOpenPickers(db, groupId, groupConfig.competition_id, now, resolvedRound),
  ])
  const openPickers =
    hiddenGroupPickers ??
    indexOpenPickers(
      predictionsResult.results.filter((r) => r.locked === 0) as {
        match_id: string
        user_id: string
      }[],
    )
  const ties = await helpers.fetchRowTies(db, predictionsResult.results)
  const leg1ByUserMatch = await buildLeg1Lookup({
    db,
    groupId,
    rows: predictionsResult.results,
    ties,
    hasRoundFilter,
    isPublic,
    userId,
    now,
    hasPrediction: helpers.hasPrediction,
  })
  const predictionsMs = Date.now() - predictionsStartedAt

  const predictionsOut = helpers.attachPredictedClassifiedToRows(
    predictionsResult.results,
    ties,
    (row, leg1MatchId) => leg1ByUserMatch.get(`${row.user_id as string}:${leg1MatchId}`) ?? null,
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
}
