import type { D1Database, D1PreparedStatement } from '@cloudflare/workers-types'
import { calculatePoints, MULTIPLIER_SQL } from '../matches/scoring'
import { CallBudgetExhaustedError, callsLeft, type CallBudget } from '../matches/callBudget'
import { notBannedSql, compareBinary } from './ranking'

export const LIVE_SNAPSHOT_MIN_CALLS = 2

export interface LiveSnapshotOutcome {
  upserted: number
  deleted: number
  skipped: boolean
}

export interface LivePartialStanding {
  user_id: string
  position: number
  round_points: number
  round_exact: number
  season_position: number
  season_points: number
  season_exact: number
}

interface LivePartialPayload {
  round: string
  standings: LivePartialStanding[]
}

export type LivePartialResponse =
  | { status: 'live'; round: string; updated_at: string; next_start?: string; standings: LivePartialStanding[] }
  | { status: 'none'; stale?: true }

interface RoundTarget {
  competition_id: string
  round: string
}

interface GroupTarget {
  group_id: string
  competition_id: string
  round: string
}

interface MatchScoreRow {
  id: string
  status: string
  home_score: number | null
  away_score: number | null
  scored_at: string | null
}

interface PredictionRow {
  user_id: string
  match_id: string
  predicted_home_score: number
  predicted_away_score: number
  points_awarded: number | null
  penalty_points: number | null
  classified_points: number | null
  multiplier: number
  live_multiplier: number
  points_exact: number
  points_winner: number
}

interface MemberRow {
  user_id: string
  joined_at: string
  total_points?: number
  exact_hits?: number
}

const NUMBERED_ROUND_SQL = `m.round GLOB '[0-9]*' AND m.round NOT GLOB '*[^0-9]*'`

const LIVE_MATCH_SQL = `m.status = 'live' AND m.postponed = 0 AND ${NUMBERED_ROUND_SQL}`

const UNSCORED_MATCH_SQL = `m.postponed = 0 AND (m.status != 'finished' OR m.scored_at IS NULL)`

const ROUNDS_TO_REFRESH_SQL = `WITH stored AS MATERIALIZED (
    SELECT s.competition_id, s.round, MAX(s.updated_at) AS updated_at
    FROM live_round_snapshots s
    JOIN groups g ON g.id = s.group_id AND g.competition_id = s.competition_id
    WHERE g.deleted_at IS NULL
    GROUP BY s.competition_id, s.round)
  SELECT DISTINCT m.competition_id, m.round
  FROM matches m
  WHERE ${LIVE_MATCH_SQL}
  UNION
  SELECT s.competition_id, s.round
  FROM stored s
  JOIN matches m ON m.competition_id = s.competition_id AND m.round = s.round
  WHERE m.postponed = 0
    AND s.competition_id NOT IN (SELECT m.competition_id FROM matches m WHERE ${LIVE_MATCH_SQL})
  GROUP BY s.competition_id, s.round
  HAVING MAX(${UNSCORED_MATCH_SQL})
    AND MAX(m.status = 'finished'
      AND (m.scored_at IS NULL OR julianday(m.scored_at) >= julianday(s.updated_at)))`

const GROUPS_FOR_ROUND_SQL = `SELECT g.id AS group_id, g.competition_id, ? AS round
  FROM groups g
  WHERE g.deleted_at IS NULL
    AND g.competition_id = ?`

const ROUND_MATCHES_SQL = `SELECT id, status, home_score, away_score, scored_at
  FROM matches
  WHERE competition_id = ?
    AND round = ?
    AND postponed = 0`

const ROUND_PREDICTIONS_SQL = `SELECT
    p.user_id,
    p.match_id,
    p.predicted_home_score,
    p.predicted_away_score,
    p.points_awarded,
    p.penalty_points,
    p.classified_points,
    p.multiplier,
    (${MULTIPLIER_SQL}) AS live_multiplier,
    g.points_exact,
    g.points_winner
  FROM groups g
  CROSS JOIN matches m ON m.competition_id = g.competition_id AND m.round = ? AND m.postponed = 0
  CROSS JOIN group_members gm ON gm.group_id = g.id
  CROSS JOIN predictions p ON p.user_id = gm.user_id AND p.group_id = g.id AND p.match_id = m.id
  WHERE g.id = ?`

const MEMBERS_SQL = `SELECT gm.user_id, gm.joined_at,
    COALESCE(l.total_points, 0) AS total_points,
    COALESCE(l.exact_hits, 0) AS exact_hits
  FROM group_members gm
  INNER JOIN users u ON u.id = gm.user_id
  LEFT JOIN leaderboard l ON l.group_id = gm.group_id AND l.user_id = gm.user_id
  WHERE gm.group_id = ? AND ${notBannedSql('gm')}`

const UPSERT_SQL = `INSERT INTO live_round_snapshots (group_id, competition_id, round, updated_at, payload)
  VALUES (?, ?, ?, ?, ?)
  ON CONFLICT (group_id) DO UPDATE SET
    competition_id = excluded.competition_id,
    round = excluded.round,
    updated_at = excluded.updated_at,
    payload = excluded.payload`

const READ_SQL = `SELECT s.round, s.updated_at, s.payload,
    (SELECT MIN(m.start_time) FILTER (WHERE m.status = 'scheduled')
       FROM matches m WHERE m.competition_id = s.competition_id AND m.round = s.round
         AND m.postponed = 0
       HAVING MAX(m.status = 'live' OR (m.status = 'finished' AND
         (m.scored_at IS NULL OR julianday(m.scored_at) >= julianday(s.updated_at)))) = 0) AS next_start
  FROM live_round_snapshots s
  WHERE s.group_id = ?`

function hasStarted(match: MatchScoreRow): boolean {
  return match.status === 'live' || match.status === 'finished'
}

function pointsForPrediction(match: MatchScoreRow, prediction: PredictionRow): number {
  const scored =
    match.status === 'finished' &&
    match.scored_at !== null &&
    prediction.points_awarded !== null
  const multiplier = scored
    ? prediction.multiplier || 1
    : prediction.live_multiplier || 1
  if (scored) {
    return (
      ((prediction.points_awarded ?? 0) +
        (prediction.penalty_points ?? 0) +
        (prediction.classified_points ?? 0)) * multiplier
    )
  }
  if (match.home_score === null || match.away_score === null) return 0
  if (!hasStarted(match)) return 0
  return calculatePoints({
    actualHome: match.home_score,
    actualAway: match.away_score,
    predictedHome: prediction.predicted_home_score,
    predictedAway: prediction.predicted_away_score,
    pointsExact: prediction.points_exact,
    pointsWinner: prediction.points_winner,
  }) * multiplier
}

function pointsAlreadyInLeaderboard(prediction: PredictionRow): number {
  return (
    ((prediction.points_awarded ?? 0) +
      (prediction.penalty_points ?? 0) +
      (prediction.classified_points ?? 0)) *
    (prediction.multiplier || 1)
  )
}

function exactAlreadyInLeaderboard(prediction: PredictionRow): boolean {
  return (
    prediction.points_exact > prediction.points_winner &&
    prediction.points_awarded === prediction.points_exact
  )
}

function isExactHit(match: MatchScoreRow, prediction: PredictionRow): boolean {
  if (match.home_score === null || match.away_score === null) return false
  if (!hasStarted(match)) return false
  if (prediction.points_exact <= prediction.points_winner) return false
  if (match.status === 'finished' && match.scored_at !== null) {
    return prediction.points_awarded === prediction.points_exact
  }
  return (
    prediction.predicted_home_score === match.home_score &&
    prediction.predicted_away_score === match.away_score
  )
}

interface LiveTotal {
  user_id: string
  joined_at: string
  points: number
  exact: number
  seasonPoints: number
  seasonExact: number
}

function compareEntry(a: LiveTotal, b: LiveTotal): number {
  return compareBinary(a.joined_at, b.joined_at) || compareBinary(a.user_id, b.user_id)
}

export function computeLivePartialStandings(
  members: MemberRow[],
  matches: MatchScoreRow[],
  predictions: PredictionRow[],
): LivePartialStanding[] {
  const matchById = new Map(matches.map((match) => [match.id, match]))
  const totals = new Map<string, LiveTotal>()
  for (const member of members) {
    totals.set(member.user_id, {
      user_id: member.user_id,
      joined_at: member.joined_at,
      points: 0,
      exact: 0,
      seasonPoints: member.total_points ?? 0,
      seasonExact: member.exact_hits ?? 0,
    })
  }
  for (const prediction of predictions) {
    const match = matchById.get(prediction.match_id)
    const total = totals.get(prediction.user_id)
    if (!match || !total) continue
    const points = pointsForPrediction(match, prediction)
    const exact = isExactHit(match, prediction) ? 1 : 0
    total.points += points
    total.exact += exact
    total.seasonPoints += points - pointsAlreadyInLeaderboard(prediction)
    total.seasonExact += exact - (exactAlreadyInLeaderboard(prediction) ? 1 : 0)
  }

  const seasonPosition = new Map(
    [...totals.values()]
      .sort(
        (a, b) =>
          b.seasonPoints - a.seasonPoints || b.seasonExact - a.seasonExact || compareEntry(a, b),
      )
      .map((total, index) => [total.user_id, index + 1]),
  )

  return [...totals.values()]
    .sort((a, b) => b.points - a.points || b.exact - a.exact || compareEntry(a, b))
    .map((total, index) => ({
      user_id: total.user_id,
      position: index + 1,
      round_points: total.points,
      round_exact: total.exact,
      season_position: seasonPosition.get(total.user_id) ?? index + 1,
      season_points: total.seasonPoints,
      season_exact: total.seasonExact,
    }))
}

async function fetchRoundsToRefresh(db: D1Database): Promise<RoundTarget[]> {
  const { results } = await db.prepare(ROUNDS_TO_REFRESH_SQL).all<RoundTarget>()
  return results ?? []
}

function gate(budget: CallBudget | undefined, needed: number): void {
  if (budget && callsLeft(budget) < needed) throw new CallBudgetExhaustedError()
}

async function fetchGroupsForRound(
  db: D1Database,
  competitionId: string,
  round: string,
): Promise<GroupTarget[]> {
  const { results } = await db
    .prepare(GROUPS_FOR_ROUND_SQL)
    .bind(round, competitionId)
    .all<GroupTarget>()
  return results ?? []
}

const SNAPSHOT_PRUNE_SQL = `SELECT s.group_id,
    (SELECT COUNT(*) FROM matches m
      WHERE m.competition_id = s.competition_id AND m.round = s.round
        AND ${UNSCORED_MATCH_SQL}) AS unscored
  FROM live_round_snapshots s`

async function pruneSnapshots(db: D1Database, budget?: CallBudget): Promise<number> {
  gate(budget, 1)
  const { results } = await db
    .prepare(SNAPSHOT_PRUNE_SQL)
    .all<{ group_id: string; unscored: number }>()
  const stale = (results ?? []).filter((row) => (row.unscored ?? 0) === 0)
  if (stale.length === 0) return 0
  gate(budget, 1)
  await db.batch(
    stale.map((row) =>
      db.prepare(`DELETE FROM live_round_snapshots WHERE group_id = ?`).bind(row.group_id),
    ),
  )
  return stale.length
}

export async function refreshLiveRoundSnapshots(
  db: D1Database,
  nowIso = new Date().toISOString(),
  budget?: CallBudget,
): Promise<LiveSnapshotOutcome> {
  try {
    gate(budget, LIVE_SNAPSHOT_MIN_CALLS)
    const rounds = await fetchRoundsToRefresh(db)
    const targets: GroupTarget[] = []
    if (rounds.length > 0) {
      gate(budget, rounds.length)
      for (const target of rounds) {
        targets.push(...(await fetchGroupsForRound(db, target.competition_id, target.round)))
      }
    }
    let upserted = 0
    if (targets.length > 0) {
      gate(budget, 2)
      const roundKey = (competitionId: string, round: string) => `${competitionId}\0${round}`
      const roundMatchIndex = new Map<string, number>()
      const reads: D1PreparedStatement[] = []
      for (const group of targets) {
        const key = roundKey(group.competition_id, group.round)
        if (!roundMatchIndex.has(key)) {
          roundMatchIndex.set(key, reads.length)
          reads.push(db.prepare(ROUND_MATCHES_SQL).bind(group.competition_id, group.round))
        }
      }
      const groupReadOffset = reads.length
      for (const group of targets) {
        reads.push(
          db.prepare(MEMBERS_SQL).bind(group.group_id),
          db.prepare(ROUND_PREDICTIONS_SQL).bind(group.round, group.group_id),
        )
      }
      const readResults = await db.batch(reads)
      const upserts = targets.map((group, index) => {
        const members = (readResults[groupReadOffset + index * 2]?.results ?? []) as MemberRow[]
        const matches = (readResults[roundMatchIndex.get(roundKey(group.competition_id, group.round))!]?.results ?? []) as MatchScoreRow[]
        const predictions = (readResults[groupReadOffset + index * 2 + 1]?.results ?? []) as PredictionRow[]
        const payload: LivePartialPayload = {
          round: group.round,
          standings: computeLivePartialStandings(members, matches, predictions),
        }
        return db
          .prepare(UPSERT_SQL)
          .bind(group.group_id, group.competition_id, group.round, nowIso, JSON.stringify(payload))
      })
      await db.batch(upserts)
      upserted = targets.length
    }
    const deleted = await pruneSnapshots(db, budget)
    return { upserted, deleted, skipped: false }
  } catch (error) {
    if (error instanceof CallBudgetExhaustedError) {
      return { upserted: 0, deleted: 0, skipped: true }
    }
    throw error
  }
}

export async function readLivePartial(
  db: D1Database,
  groupId: string,
  now = Date.now(),
): Promise<LivePartialResponse> {
  const row = await db
    .prepare(READ_SQL)
    .bind(groupId)
    .first<{ round: string; updated_at: string; payload: string; next_start: string | null }>()
  if (!row) return { status: 'none' }
  const expires = Math.max(
    Date.parse(row.updated_at) + 15 * 60_000,
    row.next_start ? Date.parse(row.next_start) + 15 * 60_000 : 0,
  )
  if (!(expires > now)) return { status: 'none', stale: true }

  let payload: LivePartialPayload
  try {
    payload = JSON.parse(row.payload) as LivePartialPayload
  } catch {
    return { status: 'none' }
  }
  if (!payload || payload.round !== row.round || !Array.isArray(payload.standings)) {
    return { status: 'none' }
  }

  return {
    status: 'live',
    round: row.round,
    updated_at: row.updated_at,
    ...(row.next_start ? { next_start: row.next_start } : {}),
    standings: payload.standings,
  }
}

