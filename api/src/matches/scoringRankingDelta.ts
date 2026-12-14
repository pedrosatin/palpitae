import type { D1Database } from '@cloudflare/workers-types'

export interface DeltaSql {
  predictionPoints: string
  exactHit: string
  activeGroup: string
  unchangedResult: string
}

export function rankingDeltaStatement(db: D1Database, sql: DeltaSql) {
  return db.prepare(
    `INSERT INTO leaderboard (group_id, user_id, total_points, exact_hits, last_updated)
     SELECT p.group_id, p.user_id,
       SUM(json_extract(scored.value, '$[1]') + json_extract(scored.value, '$[2]')
         + json_extract(scored.value, '$[3]') * g.points_classified
         - (${sql.predictionPoints})),
       SUM((CASE WHEN g.points_exact > g.points_winner
              AND json_extract(scored.value, '$[1]') = g.points_exact THEN 1 ELSE 0 END)
         - (${sql.exactHit})), ?
     FROM json_each(?) AS scored
     JOIN predictions p ON p.id = json_extract(scored.value, '$[0]')
     JOIN groups g ON g.id = p.group_id AND ${sql.activeGroup}
     WHERE ${sql.unchangedResult}
     GROUP BY p.group_id, p.user_id
     ON CONFLICT (group_id, user_id) DO UPDATE SET
       total_points = total_points + excluded.total_points,
       exact_hits = exact_hits + excluded.exact_hits, last_updated = excluded.last_updated`,
  )
}
