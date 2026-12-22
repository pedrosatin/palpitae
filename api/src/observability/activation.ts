export const activationSql = `
WITH signups AS (
  SELECT EXISTS (
    SELECT 1 FROM group_members gm JOIN groups g ON g.id = gm.group_id
    WHERE gm.user_id = u.id AND g.deleted_at IS NULL
      AND datetime(gm.joined_at) BETWEEN datetime(u.created_at) AND datetime(u.created_at, '+1 day')
  ) AS joined
  FROM users u
  WHERE datetime(u.created_at) BETWEEN datetime('now', '-30 days') AND datetime('now', '-1 day')
), new_groups AS (
  SELECT EXISTS (
    SELECT 1 FROM group_members gm
    WHERE gm.group_id = g.id AND gm.user_id <> g.owner_user_id
      AND datetime(gm.joined_at) BETWEEN datetime(g.created_at) AND datetime(g.created_at, '+1 day')
  ) AS grew
  FROM groups g JOIN users u ON u.id = g.owner_user_id
  WHERE g.deleted_at IS NULL
    AND datetime(g.created_at) BETWEEN datetime('now', '-30 days') AND datetime('now', '-1 day')
    AND datetime(u.created_at) BETWEEN datetime('now', '-30 days') AND datetime(g.created_at)
), members AS MATERIALIZED (
  SELECT EXISTS (
    SELECT 1 FROM matches m
    WHERE m.competition_id = g.competition_id AND m.postponed = 0
      AND datetime(m.start_time) > datetime(gm.joined_at)
      AND datetime(m.created_at) <= datetime(gm.joined_at, '+1 day')
  ) AS available, EXISTS (
    SELECT 1 FROM predictions p
    WHERE p.group_id = gm.group_id AND p.user_id = gm.user_id
      AND datetime(p.created_at) BETWEEN datetime(gm.joined_at) AND datetime(gm.joined_at, '+1 day')
  ) AS predicted
  FROM group_members gm JOIN groups g ON g.id = gm.group_id
  WHERE g.deleted_at IS NULL
    AND datetime(gm.joined_at) BETWEEN datetime('now', '-30 days') AND datetime('now', '-1 day')
)
SELECT 'signup' AS stage, count(*) AS total, count(*) FILTER (WHERE joined) AS converted FROM signups
UNION ALL
SELECT 'group', count(*), count(*) FILTER (WHERE grew) FROM new_groups
UNION ALL
SELECT 'prediction', count(*), count(*) FILTER (WHERE predicted) FROM members WHERE available OR predicted
UNION ALL
SELECT 'noSchedule', count(*), 0 FROM members WHERE NOT available AND NOT predicted`

export async function activation24h(db: D1Database) {
  const { results } = await db.prepare(activationSql).all<{
    stage: string
    total: number
    converted: number
  }>()
  return Object.fromEntries(
    results.map(({ stage, total, converted }) => [
      stage,
      { total, converted, percent: total ? Math.round((1000 * converted) / total) / 10 : null },
    ]),
  )
}
