import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it } from 'vitest'
import { createSqliteD1 } from '../testing/sqliteD1'
import { runOfflineTick } from './tick'

const DEMO_SEED = readFileSync(new URL('../../seeds/demo.sql', import.meta.url), 'utf8')
const DEMO_GROUP = '00000000-0000-4000-8000-0000000000d3'

const handles: ReturnType<typeof createSqliteD1>['sqlite'][] = []
afterEach(() => {
  for (const sqlite of handles.splice(0)) sqlite.close()
})

function seeded() {
  const { sqlite, db } = createSqliteD1()
  handles.push(sqlite)
  sqlite.exec(DEMO_SEED)
  return { sqlite, db }
}

function leaderboard(sqlite: ReturnType<typeof seeded>['sqlite']) {
  return sqlite
    .prepare(
      `SELECT user_id, total_points, exact_hits FROM leaderboard WHERE group_id = ? ORDER BY user_id`,
    )
    .all(DEMO_GROUP)
}

describe('seed de demonstração', () => {
  it('põe o jogo ao vivo em andamento e os da rodada 3 no futuro, relativos a agora', () => {
    const { sqlite } = seeded()
    const rows = sqlite
      .prepare(`SELECT id, status, start_time FROM matches WHERE round = '3' ORDER BY id`)
      .all() as { id: string; status: string; start_time: string }[]
    const now = Date.now()
    const live = rows.find((row) => row.id === 'demo-m5')!
    expect(live.status).toBe('live')
    expect(Date.parse(live.start_time)).toBeLessThan(now)
    expect(Date.parse(live.start_time)).toBeGreaterThan(now - 2 * 60 * 60 * 1000)
    for (const row of rows.filter((r) => r.id !== 'demo-m5')) {
      expect(row.status).toBe('scheduled')
      expect(Date.parse(row.start_time)).toBeGreaterThan(now)
    }
  })

  it('reaplicado, reinicia a demonstração e mantém quem entrou no grupo', () => {
    const { sqlite } = seeded()
    sqlite.exec(`
      INSERT INTO users (id,email,provider,provider_id) VALUES ('op','op@test.com','google','op');
      INSERT INTO group_members (id,group_id,user_id,role,joined_at)
        VALUES ('gm-op','${DEMO_GROUP}','op','member','2026-12-10T00:00:00Z');
      INSERT INTO predictions (id,user_id,group_id,match_id,predicted_home_score,predicted_away_score)
        VALUES ('p-op','op','${DEMO_GROUP}','demo-m6',2,2);
      UPDATE matches SET status = 'finished', home_score = 3, away_score = 0 WHERE id = 'demo-m5';
    `)

    sqlite.exec(DEMO_SEED)

    expect(
      sqlite.prepare(`SELECT status, home_score FROM matches WHERE id = 'demo-m5'`).get(),
    ).toEqual({ status: 'live', home_score: 1 })
    expect(sqlite.prepare(`SELECT COUNT(*) AS n FROM predictions WHERE user_id = 'op'`).get()).toEqual(
      { n: 0 },
    )
    expect(
      sqlite.prepare(`SELECT COUNT(*) AS n FROM group_members WHERE user_id = 'op'`).get(),
    ).toEqual({ n: 1 })
  })
})

describe('runOfflineTick', () => {
  it('materializa a parcial da rodada ao vivo sem pontuar nada', async () => {
    const { sqlite, db } = seeded()

    const result = await runOfflineTick(db, undefined)

    expect(result.matchesScored).toBe(0)
    expect(result.snapshot).toMatchObject({ upserted: 1, skipped: false })
    const snapshot = sqlite
      .prepare(`SELECT round, payload FROM live_round_snapshots WHERE group_id = ?`)
      .get(DEMO_GROUP) as { round: string; payload: string }
    expect(snapshot.round).toBe('3')
    expect(JSON.parse(snapshot.payload).standings).toHaveLength(3)
  })

  it('pontua o jogo encerrado à mão e o ranking bate com o seed', async () => {
    const { sqlite, db } = seeded()
    const before = leaderboard(sqlite)
    sqlite.exec(
      `UPDATE matches SET status = 'finished', home_score = 2, away_score = 0 WHERE id = 'demo-m5'`,
    )

    const result = await runOfflineTick(db, undefined)

    expect(result).toMatchObject({ matchesScored: 1, failures: 0 })
    expect(before).toEqual([
      { user_id: 'demo-ana', total_points: 10, exact_hits: 2 },
      { user_id: 'demo-bia', total_points: 3, exact_hits: 1 },
      { user_id: 'demo-caio', total_points: 6, exact_hits: 2 },
    ])
    expect(leaderboard(sqlite)).toEqual([
      { user_id: 'demo-ana', total_points: 13, exact_hits: 3 },
      { user_id: 'demo-bia', total_points: 4, exact_hits: 1 },
      { user_id: 'demo-caio', total_points: 6, exact_hits: 2 },
    ])
  })
})
