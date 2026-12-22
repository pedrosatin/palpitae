/// <reference types="node" />
import { Miniflare, convertV4MiniflareOptions } from 'miniflare'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSqliteD1 } from '../testing/sqliteD1'
import { LINEAR_ROUNDS_SQL, PERIOD_AGGREGATE_SQL } from './periodStandings'

const ROUNDS = 38
const PER_ROUND = 10
const MATCHES = ROUNDS * PER_ROUND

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

async function seedGroup(groupId: string, members: number): Promise<void> {
  const memberValues: string[] = []
  for (let i = 0; i < members; i++) {
    const userId = `${groupId}-u-${i}`
    memberValues.push(`('${groupId}-gm-${i}', '${groupId}', '${userId}', 'owner')`)
    await db
      .prepare(
        `INSERT INTO users (id, email, provider, provider_id, user_name)
         VALUES (?, ?, 'google', ?, ?)`,
      )
      .bind(userId, `${userId}@example.com`, `g-${userId}`, `User ${i}`)
      .run()
  }
  await db.batch([
    db.prepare(
      `INSERT INTO groups (id, name, competition_id, owner_user_id, invite_code)
       VALUES ('${groupId}', 'Grupo ${groupId}', 'comp-rows', '${groupId}-u-0', '${groupId.toUpperCase()}')`,
    ),
    db.prepare(`INSERT INTO group_members (id, group_id, user_id, role) VALUES ${memberValues.join(', ')}`),
  ])

  const predictionValues: string[] = []
  for (let round = 1; round <= ROUNDS; round++) {
    for (let k = 0; k < PER_ROUND; k++) {
      const matchId = `rows-m-${round}-${k}`
      for (let i = 0; i < members; i++) {
        predictionValues.push(
          `('${groupId}-p-${round}-${k}-${i}', '${groupId}-u-${i}', '${groupId}', '${matchId}', 1, 0, 1, 0, 0)`,
        )
      }
    }
  }
  const predictionStatements: D1PreparedStatement[] = []
  for (let i = 0; i < predictionValues.length; i += 400) {
    predictionStatements.push(
      db.prepare(
        `INSERT INTO predictions (
           id, user_id, group_id, match_id, predicted_home_score, predicted_away_score,
           points_awarded, penalty_points, classified_points
         ) VALUES ${predictionValues.slice(i, i + 400).join(', ')}`,
      ),
    )
  }
  await db.batch(predictionStatements)
}

async function measure(sql: string, binds: (string | number)[]): Promise<number> {
  const result = await db.prepare(sql).bind(...binds).all()
  return Number(result.meta.rows_read)
}

beforeAll(async () => {
  mf = new Miniflare(
    convertV4MiniflareOptions({
      modules: true,
      script: 'export default { fetch() { return new Response("ok") } }',
      compatibilityDate: '2026-08-01',
      d1Databases: { DB: 'period-standings-rows-read-db' },
    }),
  )
  db = (await mf.getD1Database('DB')) as unknown as D1Database

  for (const sql of schemaStatements()) {
    await db.prepare(sql).run()
  }

  const matchValues: string[] = []
  for (let round = 1; round <= ROUNDS; round++) {
    for (let k = 0; k < PER_ROUND; k++) {
      const month = String(1 + (round % 9)).padStart(2, '0')
      matchValues.push(
        `('rows-m-${round}-${k}', 'comp-rows', 'ext-${round}-${k}', 'football-data', 't-h', 't-a',
          '2027-${month}-15T20:00:00Z', 'finished', '${round}', 'REGULAR_SEASON', 0,
          '2027-${month}-16T00:00:00Z', 1, 0)`,
      )
    }
  }

  await db.batch([
    db
      .prepare(
        `INSERT INTO competitions (id, name, slug, season, status, type, penalty_phases, visibility)
         VALUES ('comp-rows', 'Liga', 'liga-2027', '2027', 'ongoing', 'league', '[]', 'public')`,
      ),
    db.prepare(`INSERT INTO teams (id, name, short_name, slug) VALUES ('t-h', 'Time H', 'TH', 'time-h'), ('t-a', 'Time A', 'TA', 'time-a')`),
    db.prepare(
      `INSERT INTO matches (
         id, competition_id, external_id, provider, home_team_id, away_team_id,
         start_time, status, round, phase, postponed, scored_at, home_score, away_score
       ) VALUES ${matchValues.join(', ')}`,
    ),
  ])

  await seedGroup('g-small', 10)
  await seedGroup('g-max', 50)
}, 240_000)

afterAll(async () => {
  await mf?.dispose()
})

describe('custo de leitura de GET /groups/:id/period-standings no D1 (Miniflare)', () => {
  it('o corte do turno lê o calendário da competição, não os palpites', async () => {
    const rowsRead = await measure(LINEAR_ROUNDS_SQL, ['g-max'])
    expect(rowsRead).toBeLessThan(1_000)
  })

  it('grupo no teto (50 membros, 380 jogos, tudo palpado) lê menos de 100 mil linhas', async () => {
    const rowsRead = await measure(PERIOD_AGGREGATE_SQL, [19, 'g-max', 'g-max'])
    expect(rowsRead).toBeLessThan(100_000)
  })

  it('o custo cresce com os palpites do próprio grupo, e o grupo pequeno fica 4x abaixo do teto', async () => {
    const small = await measure(PERIOD_AGGREGATE_SQL, [19, 'g-small', 'g-small'])
    const max = await measure(PERIOD_AGGREGATE_SQL, [19, 'g-max', 'g-max'])
    expect(small).toBeLessThan(max / 4)
    expect(small).toBeLessThan(25_000)
  })

  it('as somas conferem com o total palpado', async () => {
    const result = await db.prepare(PERIOD_AGGREGATE_SQL).bind(19, 'g-max', 'g-max').all<{
      user_id: string
      points: number
    }>()
    const total = (result.results ?? []).reduce((sum, row) => sum + row.points, 0)
    expect(total).toBe(MATCHES * 50)
  })
})
