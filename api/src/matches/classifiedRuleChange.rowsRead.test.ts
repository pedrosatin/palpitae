import { Miniflare, convertV4MiniflareOptions } from 'miniflare'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSqliteD1 } from '../testing/sqliteD1'
import { classifiedRuleChangeStatements } from './scoring'

let mf: Miniflare
let db: D1Database

function schemaStatements(): string[] {
  const { sqlite } = createSqliteD1()
  const rows = sqlite
    .prepare(
      `SELECT sql FROM sqlite_master
       WHERE sql IS NOT NULL AND type IN ('table', 'view', 'index')
         AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'
       ORDER BY CASE type WHEN 'table' THEN 0 WHEN 'view' THEN 1 ELSE 2 END, rowid`,
    )
    .all() as Array<{ sql: string }>
  sqlite.close()
  return rows.map((r) => r.sql)
}

async function seedGroup(groupId: string, members: number, matches: number): Promise<void> {
  const userValues: string[] = []
  const memberValues: string[] = []
  const predictionValues: string[] = []

  for (let u = 0; u < members; u++) {
    const userId = `${groupId}-u-${u}`
    userValues.push(`('${userId}', '${userId}@example.com', 'google', 'gp-${userId}')`)
    memberValues.push(
      `('gm-${userId}', '${groupId}', '${userId}', '${u === 0 ? 'owner' : 'member'}', '2026-01-01T00:00:00Z')`,
    )
    for (let m = 0; m < matches; m++) {
      const home = u % 3
      const away = (u + m) % 3
      predictionValues.push(
        `('p-${userId}-m-${m}', '${userId}', '${groupId}', 'm-${m}', ${home}, ${away}, ${home === away ? "'home'" : 'NULL'}, 0, 0, 0)`,
      )
    }
  }

  await db.batch([
    db.prepare(
      `INSERT INTO users (id, email, provider, provider_id) VALUES ${userValues.join(', ')}`,
    ),
    db.prepare(
      `INSERT INTO groups (id, name, competition_id, owner_user_id, invite_code, points_exact, points_winner, points_penalty, points_classified)
       VALUES ('${groupId}', 'Grupo ${groupId}', 'comp-ko', '${groupId}-u-0', 'CODE${groupId.slice(-4).toUpperCase()}', 3, 1, 1, 0)`,
    ),
    db.prepare(
      `INSERT INTO group_members (id, group_id, user_id, role, joined_at) VALUES ${memberValues.join(', ')}`,
    ),
  ])

  const chunk = 200
  for (let i = 0; i < predictionValues.length; i += chunk) {
    const slice = predictionValues.slice(i, i + chunk)
    await db
      .prepare(
        `INSERT INTO predictions (
           id, user_id, group_id, match_id, predicted_home_score, predicted_away_score,
           predicted_penalty_winner, points_awarded, penalty_points, classified_points
         ) VALUES ${slice.join(', ')}`,
      )
      .run()
  }
}

async function measureUpdateRowsRead(groupId: string, pointsClassified: number): Promise<number> {
  const statements = await classifiedRuleChangeStatements(db, groupId, 'comp-ko', pointsClassified)
  const updateResult = await statements[1]!.run()
  return Number(updateResult.meta.rows_read)
}

beforeAll(async () => {
  mf = new Miniflare(
    convertV4MiniflareOptions({
      modules: true,
      script: 'export default { fetch() { return new Response("ok") } }',
      compatibilityDate: '2026-08-01',
      d1Databases: { DB: 'classified-rule-change-rows-read-db' },
    }),
  )
  db = (await mf.getD1Database('DB')) as unknown as D1Database
  for (const sql of schemaStatements()) {
    await db.prepare(sql).run()
  }

  const matchValues: string[] = []
  for (let m = 0; m < 32; m++) {
    matchValues.push(
      `('m-${m}', 'comp-ko', 'ext-${m}', 'football-data', 't0', 't1', '2026-06-01T19:00:00Z', 'finished', '1', 'LAST_16', 0, '2026-06-02T00:00:00Z', 2, 1)`,
    )
  }
  await db.batch([
    db.prepare(
      `INSERT INTO competitions (id, name, slug, season, status, type, penalty_phases, visibility)
       VALUES ('comp-ko', 'Copa', 'copa-2026', '2026', 'ongoing', 'cup', '["LAST_16"]', 'public')`,
    ),
    db.prepare(`INSERT INTO teams (id, name, short_name, slug) VALUES ('t0', 'A', 'A', 'a')`),
    db.prepare(`INSERT INTO teams (id, name, short_name, slug) VALUES ('t1', 'B', 'B', 'b')`),
    db.prepare(
      `INSERT INTO matches (
         id, competition_id, external_id, provider, home_team_id, away_team_id,
         start_time, status, round, phase, postponed, scored_at, home_score, away_score
       ) VALUES ${matchValues.join(', ')}`,
    ),
  ])

  await seedGroup('g100', 5, 20)
  await seedGroup('g800', 25, 32)
}, 180_000)

afterAll(async () => {
  await mf?.dispose()
})

describe('custo de leitura do recálculo de bônus de classificado no D1 (Miniflare)', () => {
  it('cresce de forma linear entre K=100 e K=800', async () => {
    const rowsSmall = await measureUpdateRowsRead('g100', 2)
    const rowsLarge = await measureUpdateRowsRead('g800', 2)

    console.info(
      JSON.stringify({
        k100_rows_read: rowsSmall,
        k800_rows_read: rowsLarge,
        ratio: Number((rowsLarge / rowsSmall).toFixed(2)),
      }),
    )

    expect(rowsLarge).toBeLessThan(10_000)
    expect(rowsLarge / rowsSmall).toBeLessThan(12)
  })
})
