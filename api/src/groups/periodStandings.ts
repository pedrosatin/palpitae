import type { D1Database } from '@cloudflare/workers-types'
import { KNOCKOUT_PHASES } from '../matches/rounds'
import { EXACT_HIT_SQL, PREDICTION_POINTS_SQL } from '../matches/scoring'
import { notBannedSql } from './ranking'

interface PeriodStandingRow {
  user_id: string
  points: number
  exact_hits: number
}

export interface TurnoCut {
  cut_round: number
  last_round: number
}

export interface PeriodStandingsResponse {
  turno: TurnoCut | null
  months: string[]
  standings: Record<string, PeriodStandingRow[]>
}

interface LeagueRoundsRow {
  distinct_rounds: number
  last_round: number | null
}

interface AggregatedRow {
  user_id: string
  joined_at: string
  turno_id: string | null
  month_key: string | null
  points: number
  exacts: number
}

const NUMERIC_ROUND_SQL = `m.round GLOB '[0-9]*' AND m.round NOT GLOB '*[^0-9]*'`

const NON_KNOCKOUT_PHASE_SQL = `COALESCE(m.phase, '') NOT IN (${KNOCKOUT_PHASES.map((phase) => `'${phase}'`).join(', ')})`

const LINEAR_ROUND_SQL = `${NUMERIC_ROUND_SQL} AND ${NON_KNOCKOUT_PHASE_SQL}`

export const LINEAR_ROUNDS_SQL = `SELECT
          COUNT(DISTINCT m.round) AS distinct_rounds,
          MAX(CAST(m.round AS INTEGER)) AS last_round
        FROM groups g
        JOIN competitions c ON c.id = g.competition_id
        JOIN matches m ON m.competition_id = g.competition_id
        WHERE g.id = ?
          AND c.type = 'league'
          AND ${LINEAR_ROUND_SQL}`

export const PERIOD_AGGREGATE_SQL = `WITH agg AS MATERIALIZED (
          SELECT
            p.user_id,
            CASE
              WHEN ${LINEAR_ROUND_SQL} AND CAST(m.round AS INTEGER) <= ? THEN 'turno-1'
              WHEN ${LINEAR_ROUND_SQL} THEN 'turno-2'
              ELSE NULL
            END AS turno_id,
            strftime('%Y-%m', m.start_time, '-3 hours') AS month_key,
            SUM(${PREDICTION_POINTS_SQL}) AS points,
            SUM(${EXACT_HIT_SQL}) AS exacts
          FROM predictions p
          JOIN groups g ON g.id = p.group_id
          JOIN matches m ON m.id = p.match_id AND m.competition_id = g.competition_id
          WHERE p.group_id = ?
            AND ((m.status = 'finished' AND m.scored_at IS NOT NULL)
              OR ${PREDICTION_POINTS_SQL} <> 0 OR ${EXACT_HIT_SQL} <> 0)
          GROUP BY p.user_id, turno_id, month_key
        )
        SELECT
          gm.user_id,
          gm.joined_at,
          a.turno_id,
          a.month_key,
          COALESCE(a.points, 0) AS points,
          COALESCE(a.exacts, 0) AS exacts
        FROM group_members gm
        INNER JOIN users u ON gm.user_id = u.id
        LEFT JOIN agg a ON a.user_id = gm.user_id
        WHERE gm.group_id = ? AND ${notBannedSql('gm')}`

const MIN_LINEAR_ROUNDS = 2

/**
 * Corte do turno: metade das rodadas lineares, para cima. 38 rodadas cortam na
 * 19; 19 cortam na 10.
 */
export function turnoCutRound(lastRound: number): number {
  return Math.ceil(lastRound / 2)
}

function compareBinary(a: string, b: string): number {
  if (a === b) return 0
  return a < b ? -1 : 1
}

type MemberAcc = PeriodStandingRow & { joined_at: string }

function ranked(rows: MemberAcc[]): PeriodStandingRow[] {
  return [...rows]
    .sort(
      (a, b) =>
        b.points - a.points ||
        b.exact_hits - a.exact_hits ||
        compareBinary(a.joined_at, b.joined_at) ||
        compareBinary(a.user_id, b.user_id),
    )
    .map(({ user_id, points, exact_hits }) => ({ user_id, points, exact_hits }))
}

/**
 * Linhas do D1 em períodos: turnos sempre completos (membro sem palpite entra com
 * 0) e só os meses com palpite pontuado, do mais recente para o mais antigo.
 */
export function computePeriodStandings(
  rows: AggregatedRow[],
  turno: TurnoCut | null,
): PeriodStandingsResponse {
  const members = new Map<string, string>()
  const byTurno = new Map<string, Map<string, MemberAcc>>()
  const byMonth = new Map<string, Map<string, MemberAcc>>()

  for (const row of rows) {
    members.set(row.user_id, row.joined_at)
    if (row.turno_id !== null) {
      const turn = byTurno.get(row.turno_id) ?? new Map<string, MemberAcc>()
      const acc = turn.get(row.user_id) ?? {
        user_id: row.user_id,
        joined_at: row.joined_at,
        points: 0,
        exact_hits: 0,
      }
      acc.points += row.points
      acc.exact_hits += row.exacts
      turn.set(row.user_id, acc)
      byTurno.set(row.turno_id, turn)
    }
    if (row.month_key !== null) {
      const month = byMonth.get(row.month_key) ?? new Map<string, MemberAcc>()
      const acc = month.get(row.user_id) ?? {
        user_id: row.user_id,
        joined_at: row.joined_at,
        points: 0,
        exact_hits: 0,
      }
      acc.points += row.points
      acc.exact_hits += row.exacts
      month.set(row.user_id, acc)
      byMonth.set(row.month_key, month)
    }
  }

  const standings: Record<string, PeriodStandingRow[]> = {}
  if (turno !== null) {
    for (const turnoId of ['turno-1', 'turno-2']) {
      standings[turnoId] = ranked(zeroFill(byTurno.get(turnoId), members))
    }
  }

  const months = [...byMonth.keys()].sort((a, b) => compareBinary(b, a))
  for (const month of months) {
    standings[month] = ranked(zeroFill(byMonth.get(month), members))
  }

  return { turno, months, standings }
}

function zeroFill(
  period: Map<string, MemberAcc> | undefined,
  members: Map<string, string>,
): MemberAcc[] {
  return [...members].map(([userId, joinedAt]) => {
    const acc = period?.get(userId)
    return acc ?? { user_id: userId, joined_at: joinedAt, points: 0, exact_hits: 0 }
  })
}

/**
 * `GET /groups/:id/period-standings`: pontos por membro no 1º e no 2º turno e em
 * cada mês com palpite pontuado, derivados dos palpites já pontuados. Jogo em
 * reapuração (`scored_at` nulo) mantém os pontos gravados, como no ranking da temporada. O turno
 * existe só em liga com pelo menos `MIN_LINEAR_ROUNDS` rodadas lineares; o mês
 * segue a data do jogo em Brasília (UTC-3 fixo desde 2019).
 */
export async function getPeriodStandings(
  db: D1Database,
  groupId: string,
): Promise<PeriodStandingsResponse> {
  const rounds = await db.prepare(LINEAR_ROUNDS_SQL).bind(groupId).first<LeagueRoundsRow>()
  const turno =
    rounds !== null &&
    rounds.last_round !== null &&
    rounds.distinct_rounds >= MIN_LINEAR_ROUNDS
      ? { cut_round: turnoCutRound(rounds.last_round), last_round: rounds.last_round }
      : null

  const cut = turno?.cut_round ?? 0
  const { results } = await db
    .prepare(PERIOD_AGGREGATE_SQL)
    .bind(cut, groupId, groupId)
    .all<AggregatedRow>()
  return computePeriodStandings(results ?? [], turno)
}
