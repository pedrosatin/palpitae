/// <reference types="node" />
import { Miniflare, convertV4MiniflareOptions } from 'miniflare'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSqliteD1 } from '../testing/sqliteD1'
import { refreshLiveRoundSnapshots } from './liveRoundSnapshots'

const GROUPS = 50
const MEMBERS = 5
const ROUNDS = 38
const PER_ROUND = 10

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

function metered() {
  const calls: number[] = []
  const rowsRead = (results: D1Result[]) =>
    results.reduce((sum, result) => sum + Number(result.meta.rows_read), 0)
  const all = async (statement: Pick<D1PreparedStatement, 'all'>) => {
    const result = await statement.all()
    calls.push(rowsRead([result]))
    return result
  }
  const counted = {
    prepare(sql: string) {
      const statement = db.prepare(sql)
      return {
        all: () => all(statement),
        bind(...values: unknown[]) {
          const bound = statement.bind(...values)
          const read = bound.all.bind(bound)
          return Object.assign(bound, { all: () => all({ all: read }) })
        },
      }
    },
    async batch(statements: D1PreparedStatement[]) {
      const results = await db.batch(statements)
      calls.push(rowsRead(results))
      return results
    },
  } as unknown as D1Database
  return { counted, calls }
}

async function measure(nowIso: string) {
  const { counted, calls } = metered()
  const outcome = await refreshLiveRoundSnapshots(counted, nowIso)
  return { outcome, choosing: calls[0]!, total: calls.reduce((sum, n) => sum + n, 0) }
}

beforeAll(async () => {
  mf = new Miniflare(
    convertV4MiniflareOptions({
      modules: true,
      script: 'export default { fetch() { return new Response("ok") } }',
      compatibilityDate: '2026-08-01',
      d1Databases: { DB: 'live-round-snapshots-rows-read-db' },
    }),
  )
  db = (await mf.getD1Database('DB')) as unknown as D1Database
  for (const sql of schemaStatements()) await db.prepare(sql).run()

  const numbers = (count: number) =>
    `WITH RECURSIVE n(i) AS (SELECT 0 UNION ALL SELECT i + 1 FROM n WHERE i < ${count - 1})`
  await db.batch([
    db.prepare(`INSERT INTO competitions (id, name, slug, status) VALUES ('c', 'C', 'liga', 'ongoing')`),
    db.prepare(`INSERT INTO teams (id, name, slug) VALUES ('h', 'H', 'h'), ('v', 'V', 'v')`),
    db.prepare(`INSERT INTO users (id, email, provider, provider_id)
      ${numbers(MEMBERS)} SELECT 'u' || i, 'u' || i || '@example.com', 'google', 'g' || i FROM n`),
    db.prepare(`INSERT INTO groups (id, name, competition_id, owner_user_id, invite_code)
      ${numbers(GROUPS)} SELECT 'g' || i, 'Grupo ' || i, 'c', 'u0', 'COD-' || i FROM n`),
    db.prepare(`INSERT INTO group_members (id, group_id, user_id)
      SELECT g.id || u.id, g.id, u.id FROM groups g CROSS JOIN users u`),
    db.prepare(`INSERT INTO matches
        (id, competition_id, external_id, provider, home_team_id, away_team_id, start_time, status, round)
      ${numbers(ROUNDS * PER_ROUND)}
      SELECT 'm' || i, 'c', 'e' || i, 'test', 'h', 'v',
        strftime('%Y-%m-%dT%H:%M:%SZ', '2027-01-01', '+' || i || ' hours'),
        'scheduled', CAST(1 + i / ${PER_ROUND} AS TEXT) FROM n`),
    db.prepare(`INSERT INTO predictions
        (id, user_id, group_id, match_id, predicted_home_score, predicted_away_score)
      SELECT gm.id || m.id, gm.user_id, gm.group_id, m.id, 1, 0
      FROM group_members gm CROSS JOIN matches m WHERE m.round IN ('1', '2', '3')`),
  ])
}, 120_000)

afterAll(async () => {
  await mf?.dispose()
})

describe('custo de leitura da parcial ao vivo no D1 (50 grupos, 380 jogos)', () => {
  it('ocioso lê menos de mil linhas, e refazer custa o mesmo que atualizar com jogo ao vivo', async () => {
    const empty = await measure('2027-01-01T00:00:00Z')
    expect(empty.outcome).toEqual({ upserted: 0, deleted: 0, skipped: false })

    await db.prepare(`UPDATE matches SET status = 'live', home_score = 1, away_score = 0 WHERE id = 'm20'`).run()
    const live = await measure('2027-01-01T21:00:00Z')
    expect(live.outcome.upserted).toBe(GROUPS)

    await db
      .prepare(`UPDATE matches SET status = 'finished', scored_at = '2027-01-01 22:00:00' WHERE id = 'm20'`)
      .run()
    const redo = await measure('2027-01-01T22:10:00Z')
    expect(redo.outcome.upserted).toBe(GROUPS)

    const idle = await measure('2027-01-01T22:20:00Z')
    expect(idle.outcome).toEqual({ upserted: 0, deleted: 0, skipped: false })

    expect(empty.total).toBeLessThan(20)
    expect(idle.choosing).toBeLessThan(200)
    expect(idle.total).toBeLessThan(1_000)
    expect(redo.choosing).toBeLessThan(200)
    expect(redo.total).toBeLessThan(live.total + 200)
  }, 60_000)
})
