import type { D1Database } from '@cloudflare/workers-types'

/** Pontos de um palpite no ranking. Exige o alias `p` para `predictions`. */
export const PREDICTION_POINTS_SQL = '(p.points_awarded + p.penalty_points + p.classified_points) * p.multiplier'

/** 1 quando o palpite cravou o placar. Exige os aliases `p` (`predictions`) e `g` (`groups`). */
export const EXACT_HIT_SQL =
  'CASE WHEN g.points_exact > g.points_winner AND p.points_awarded = g.points_exact THEN 1 ELSE 0 END'

const PREDICTIONS_PER_STATEMENT = 1000

/**
 * Grupo não excluído. A pontuação e o ranking param na exclusão: pontos e ranking de
 * um grupo excluído ficam como estavam.
 * Exige o alias `g` para `groups`.
 */
export const ACTIVE_GROUP_SQL = 'g.deleted_at IS NULL'

export function isLastWrite(
  i: number,
  total: number,
  calls: number,
  maxCalls: number,
  writeCalls: number,
): boolean {
  return i === total - 1 || calls + 2 * writeCalls > maxCalls
}

interface LegSnapshot {
  id: string
  status: string
  home_score: number | null
  away_score: number | null
  home_team_id: string | null
  away_team_id: string | null
  phase: string | null
  leg: number | null
  start_time: string
}

interface ResultSnapshot extends Omit<LegSnapshot, 'status'> {
  penalty_winner: string | null
}

const UNCHANGED_RESULT_SQL = `EXISTS (SELECT 1 FROM matches WHERE id = ? AND status = 'finished'
    AND home_score = ? AND away_score = ? AND penalty_winner IS ?
    AND home_team_id = ? AND away_team_id = ? AND phase IS ? AND leg IS ? AND start_time = ?)
  AND NOT EXISTS (SELECT 1 FROM matches WHERE id = ?
    AND (status IS NOT ? OR home_score IS NOT ? OR away_score IS NOT ?
      OR home_team_id IS NOT ? OR away_team_id IS NOT ? OR phase IS NOT ?
      OR leg IS NOT ? OR start_time IS NOT ?))
  AND (? IS NULL OR EXISTS (SELECT 1 FROM matches WHERE id = ?))`

function unchangedResultBinds(m: ResultSnapshot, tie: { role?: string; partner?: LegSnapshot | null } | undefined) {
  const leg1 = tie?.role === 'leg2' ? tie.partner : null
  const prior = leg1
    ? [
        leg1.id,
        leg1.status,
        leg1.home_score,
        leg1.away_score,
        leg1.home_team_id,
        leg1.away_team_id,
        leg1.phase,
        leg1.leg,
        leg1.start_time,
      ]
    : Array.from<string | number | null>({ length: 9 }).fill(null)
  return [
    m.id,
    m.home_score,
    m.away_score,
    m.penalty_winner,
    m.home_team_id,
    m.away_team_id,
    m.phase,
    m.leg,
    m.start_time,
    ...prior,
    prior[0],
    prior[0],
  ]
}

function rankingDeltaStatement(db: D1Database) {
  return db.prepare(
    `INSERT INTO leaderboard (group_id, user_id, total_points, exact_hits, last_updated)
     SELECT p.group_id, p.user_id,
       SUM((json_extract(scored.value, '$[1]') + json_extract(scored.value, '$[2]')
         + json_extract(scored.value, '$[3]') * g.points_classified) * json_extract(scored.value, '$[4]')
         - (${PREDICTION_POINTS_SQL})),
       SUM((CASE WHEN g.points_exact > g.points_winner
              AND json_extract(scored.value, '$[1]') = g.points_exact THEN 1 ELSE 0 END)
         - (${EXACT_HIT_SQL})), ?
     FROM json_each(?) AS scored
     JOIN predictions p ON p.id = json_extract(scored.value, '$[0]')
     JOIN groups g ON g.id = p.group_id AND ${ACTIVE_GROUP_SQL}
     WHERE ${UNCHANGED_RESULT_SQL}
     GROUP BY p.group_id, p.user_id
     ON CONFLICT (group_id, user_id) DO UPDATE SET
       total_points = total_points + excluded.total_points,
       exact_hits = exact_hits + excluded.exact_hits, last_updated = excluded.last_updated`,
  )
}

export function writeStatements(
  db: D1Database,
  matches: (ResultSnapshot & { id: string })[],
  ties: Map<string, { role?: string; partner?: LegSnapshot | null }>,
  pointsByMatch: Map<string, unknown[]>,
  withDelta: boolean,
): ReturnType<D1Database['prepare']>[] {
  const rankingDeltaStmt = rankingDeltaStatement(db)
  const updatePointsStmt = db.prepare(
    `UPDATE predictions SET points_awarded = json_extract(scored.value, '$[1]'),
       penalty_points = json_extract(scored.value, '$[2]'),
       classified_points = json_extract(scored.value, '$[3]')
         * (SELECT points_classified FROM groups WHERE id = predictions.group_id),
       multiplier = json_extract(scored.value, '$[4]')
     FROM json_each(?) AS scored
     WHERE predictions.id = json_extract(scored.value, '$[0]') AND ${UNCHANGED_RESULT_SQL}
       AND EXISTS (SELECT 1 FROM groups g WHERE g.id = predictions.group_id AND ${ACTIVE_GROUP_SQL})`,
  )
  const markScoredStmt = db.prepare(
    `UPDATE matches SET scored_at = ? WHERE id = ? AND ${UNCHANGED_RESULT_SQL}`,
  )
  const now = new Date().toISOString()
  const statements: ReturnType<D1Database['prepare']>[] = []
  for (const m of matches) {
    const unchanged = unchangedResultBinds(m, ties.get(m.id))
    const scored = pointsByMatch.get(m.id) ?? []
    for (let i = 0; i < scored.length; i += PREDICTIONS_PER_STATEMENT) {
      const chunk = scored.slice(i, i + PREDICTIONS_PER_STATEMENT)
      const json = JSON.stringify(chunk)
      if (withDelta) statements.push(rankingDeltaStmt.bind(now, json, ...unchanged))
      statements.push(updatePointsStmt.bind(json, ...unchanged))
    }
    statements.push(markScoredStmt.bind(now, m.id, ...unchanged))
  }
  return statements
}
