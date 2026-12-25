import type { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, it } from 'vitest'
import { signJwt } from '../auth/jwt'
import worker from '../index'
import { createSqliteD1 } from '../testing/sqliteD1'
import type { Env } from '../types'
import { classifiedRuleChangeStatements, scoreUnprocessedMatches } from './scoring'

const SECRET = 'test-secret-classified'
const API = 'https://api.test'
const FRONT = 'https://front.test'
const USERS = ['u1', 'u2', 'u3', 'u4'] as const

const handles: DatabaseSync[] = []
afterEach(() => {
  for (const sqlite of handles.splice(0)) sqlite.close()
})

function mulberry32(seed: number) {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

type Rng = () => number
type GroupConfig = {
  id: string
  exact: number
  winner: number
  penalty: number
  oldClassified: number
  newClassified: number
}
type MatchSpec = {
  id: string
  home: string
  away: string
  phase: string
  leg: number | null
  status: string
  hs: number | null
  as: number | null
  pw: string | null
}

function randInt(rng: Rng, min: number, max: number): number {
  return min + Math.floor(rng() * (max - min + 1))
}

function randomWinner(rng: Rng): 'home' | 'away' {
  return rng() < 0.5 ? 'home' : 'away'
}

function buildGroupConfigs(rng: Rng): GroupConfig[] {
  return [
    {
      id: 'g-target',
      exact: randInt(rng, 2, 5),
      winner: randInt(rng, 1, 2),
      penalty: randInt(rng, 0, 2),
      oldClassified: randInt(rng, 0, 5),
      newClassified: randInt(rng, 0, 10),
    },
    {
      id: 'g-other',
      exact: randInt(rng, 2, 5),
      winner: randInt(rng, 1, 2),
      penalty: randInt(rng, 0, 2),
      oldClassified: randInt(rng, 0, 5),
      newClassified: randInt(rng, 0, 5),
    },
  ]
}

function buildMatchSpecs(rng: Rng): MatchSpec[] {
  const ko1Home = randInt(rng, 0, 3)
  const ko1Away = randInt(rng, 0, 3)
  const leg1Home = randInt(rng, 0, 3)
  const leg1Away = randInt(rng, 0, 3)
  const leg2Home = randInt(rng, 0, 3)
  const leg2Away = randInt(rng, 0, 3)
  const aggregateTied = leg1Home + leg2Away === leg1Away + leg2Home

  return [
    {
      id: 'm-grp',
      home: 't1',
      away: 't2',
      phase: 'GROUP_STAGE',
      leg: null,
      status: 'finished',
      hs: randInt(rng, 0, 3),
      as: randInt(rng, 0, 3),
      pw: null,
    },
    {
      id: 'm-ko-single-1',
      home: 't1',
      away: 't2',
      phase: 'LAST_16',
      leg: null,
      status: 'finished',
      hs: ko1Home,
      as: ko1Away,
      pw: ko1Home === ko1Away ? randomWinner(rng) : null,
    },
    {
      id: 'm-ko-single-2',
      home: 't3',
      away: 't4',
      phase: 'QUARTER_FINALS',
      leg: null,
      status: 'finished',
      hs: 1,
      as: 1,
      pw: randomWinner(rng),
    },
    {
      id: 'm-ko-leg1',
      home: 't5',
      away: 't6',
      phase: 'SEMI_FINALS',
      leg: 1,
      status: 'finished',
      hs: leg1Home,
      as: leg1Away,
      pw: null,
    },
    {
      id: 'm-ko-leg2',
      home: 't6',
      away: 't5',
      phase: 'SEMI_FINALS',
      leg: 2,
      status: 'finished',
      hs: leg2Home,
      as: leg2Away,
      pw: aggregateTied ? randomWinner(rng) : null,
    },
    {
      id: 'm-ko-sched',
      home: 't7',
      away: 't8',
      phase: 'FINAL',
      leg: null,
      status: 'scheduled',
      hs: null,
      as: null,
      pw: null,
    },
  ]
}

function groupSeedSqls(group: GroupConfig): string[] {
  const memberSqls = USERS.map(
    (u) =>
      `INSERT INTO group_members (id, group_id, user_id, role, joined_at)
       VALUES ('gm-${group.id}-${u}', '${group.id}', '${u}', '${u === 'u1' ? 'owner' : 'member'}', '2026-01-01 00:00:00')`,
  )
  return [
    `INSERT INTO groups (id, name, competition_id, owner_user_id, invite_code, points_exact, points_winner, points_penalty, points_classified)
     VALUES ('${group.id}', '${group.id}', 'c1', 'u1', 'INV-${group.id}', ${group.exact}, ${group.winner}, ${group.penalty}, ${group.oldClassified})`,
    ...memberSqls,
  ]
}

function matchInsertSql(match: MatchSpec, index: number): string {
  const day = String(10 + index).padStart(2, '0')
  const pwSql = match.pw ? `'${match.pw}'` : 'NULL'
  return `INSERT INTO matches (id, competition_id, external_id, provider, home_team_id, away_team_id, start_time, status, round, phase, leg, home_score, away_score, penalty_winner)
   VALUES ('${match.id}', 'c1', 'ext-${match.id}', 'test', '${match.home}', '${match.away}', '2026-06-${day}T19:00:00Z', '${match.status}', '${index + 1}', '${match.phase}', ${match.leg ?? 'NULL'}, ${match.hs ?? 'NULL'}, ${match.as ?? 'NULL'}, ${pwSql})`
}

function maybePredictionSql(rng: Rng, groupId: string, userId: string, matchId: string): string | null {
  if (rng() < 0.15) return null
  const ph = randInt(rng, 0, 3)
  const pa = randInt(rng, 0, 3)
  const ppw = ph === pa && rng() < 0.7 ? `'${randomWinner(rng)}'` : 'NULL'
  return `INSERT INTO predictions (id, user_id, group_id, match_id, predicted_home_score, predicted_away_score, predicted_penalty_winner)
   VALUES ('p-${groupId}-${userId}-${matchId}', '${userId}', '${groupId}', '${matchId}', ${ph}, ${pa}, ${ppw})`
}

function userPredictionSqls(rng: Rng, groupId: string, userId: string, matches: MatchSpec[]): string[] {
  const sqls: string[] = []
  for (const m of matches) {
    const sql = maybePredictionSql(rng, groupId, userId, m.id)
    if (sql) sqls.push(sql)
  }
  return sqls
}

function predictionSeedSqls(rng: Rng, groups: GroupConfig[], matches: MatchSpec[]): string[] {
  return groups.flatMap((g) => USERS.flatMap((u) => userPredictionSqls(rng, g.id, u, matches)))
}

function legacyUpdateClassified(
  sqlite: DatabaseSync,
  groupId: string,
  updates: { id: string; points: number }[],
) {
  const json = JSON.stringify(updates)
  sqlite
    .prepare(
      `UPDATE predictions SET classified_points = (
        SELECT json_extract(value, '$.points') FROM json_each(?) WHERE json_extract(value, '$.id') = predictions.id
      ) WHERE group_id = ? AND id IN (SELECT json_extract(value, '$.id') FROM json_each(?))`,
    )
    .run(json, groupId, json)
}

function seedRandomCompetition(seed: number) {
  const rng = mulberry32(seed)
  const a = createSqliteD1()
  const b = createSqliteD1()
  handles.push(a.sqlite, b.sqlite)

  const groups = buildGroupConfigs(rng)
  const matches = buildMatchSpecs(rng)
  const sqls: string[] = [
    `INSERT INTO competitions (id, name, slug, season, status, type, penalty_phases, visibility)
     VALUES ('c1', 'Copa', 'copa-rnd', '2026', 'ongoing', 'cup', '["LAST_16","QUARTER_FINALS","SEMI_FINALS","FINAL"]', 'public')`,
    `INSERT INTO teams (id, name, slug) VALUES
      ('t1','T1','t1'),('t2','T2','t2'),('t3','T3','t3'),('t4','T4','t4'),
      ('t5','T5','t5'),('t6','T6','t6'),('t7','T7','t7'),('t8','T8','t8')`,
    `INSERT INTO users (id, email, provider, provider_id) VALUES
      ('u1','u1@t.com','google','u1'),('u2','u2@t.com','google','u2'),
      ('u3','u3@t.com','google','u3'),('u4','u4@t.com','google','u4')`,
    ...groups.flatMap(groupSeedSqls),
    ...matches.map(matchInsertSql),
    ...predictionSeedSqls(rng, groups, matches),
  ]

  for (const sql of sqls) {
    a.sqlite.exec(sql)
    b.sqlite.exec(sql)
  }

  return { a, b, targetNewClassified: groups[0]!.newClassified }
}

function setupGroupApi(pointsClassified = 2, knockoutMatches = 6) {
  const { sqlite, db } = createSqliteD1()
  handles.push(sqlite)
  sqlite.exec(`
    INSERT INTO users (id, email, provider, provider_id) VALUES
      ('owner', 'owner@test.com', 'google', 'owner'),
      ('member', 'member@test.com', 'google', 'member');
    INSERT INTO competitions (id, name, slug, season, status, type, penalty_phases, visibility)
      VALUES ('c1', 'Copa', 'copa', '2026', 'ongoing', 'cup', '["LAST_16"]', 'public');
    INSERT INTO teams (id, name, slug) VALUES ('h', 'H', 'h'), ('a', 'A', 'a');
    INSERT INTO groups (id, name, competition_id, owner_user_id, invite_code, points_exact, points_winner, points_penalty, points_classified)
      VALUES ('g1', 'Grupo 1', 'c1', 'owner', 'GRP1-AAAA', 3, 1, 1, ${pointsClassified});
    INSERT INTO group_members (id, group_id, user_id, role, joined_at) VALUES
      ('gm-1', 'g1', 'owner', 'owner', '2026-01-01 00:00:00'),
      ('gm-2', 'g1', 'member', 'member', '2026-01-02 00:00:00');
  `)
  for (let i = 0; i < knockoutMatches; i++) {
    sqlite.exec(`
      INSERT INTO matches (id, competition_id, external_id, provider, home_team_id, away_team_id, start_time, status, round, phase, home_score, away_score, scored_at)
        VALUES ('m-${i}', 'c1', 'ext-${i}', 'test', 'h', 'a', '2026-06-01T19:00:00Z', 'finished', '1', 'LAST_16', 2, 1, '2026-06-02T00:00:00Z');
      INSERT INTO predictions (id, user_id, group_id, match_id, predicted_home_score, predicted_away_score, points_awarded, penalty_points, classified_points) VALUES
        ('p-o-${i}', 'owner', 'g1', 'm-${i}', 2, 1, 3, 0, ${pointsClassified}),
        ('p-m-${i}', 'member', 'g1', 'm-${i}', 1, 0, 1, 0, ${pointsClassified});
    `)
  }
  return { sqlite, db }
}

describe('recálculo de points_classified', () => {
  it('produz exatamente os mesmos pontos e classificação que o UPDATE antigo em cenários sorteados', async () => {
    for (let seed = 1; seed <= 25; seed++) {
      const { a, b, targetNewClassified } = seedRandomCompetition(seed)
      await scoreUnprocessedMatches('c1', a.db)
      await scoreUnprocessedMatches('c1', b.db)

      const newStatements = await classifiedRuleChangeStatements(
        a.db,
        'g-target',
        'c1',
        targetNewClassified,
      )
      await a.db.batch([
        newStatements[0]!,
        a.db
          .prepare('UPDATE groups SET points_classified = ? WHERE id = ?')
          .bind(targetNewClassified, 'g-target'),
        ...newStatements.slice(1),
      ])

      const legacyStatements = await classifiedRuleChangeStatements(
        b.db,
        'g-target',
        'c1',
        targetNewClassified,
      )
      const updates = a.sqlite
        .prepare('SELECT id, classified_points AS points FROM predictions WHERE group_id = ?')
        .all('g-target') as { id: string; points: number }[]
      b.sqlite
        .prepare('UPDATE groups SET points_classified = ? WHERE id = ?')
        .run(targetNewClassified, 'g-target')
      legacyUpdateClassified(b.sqlite, 'g-target', updates)
      await legacyStatements[2]!.run()

      const predsA = a.sqlite
        .prepare(
          'SELECT id, group_id, points_awarded, penalty_points, classified_points FROM predictions ORDER BY id',
        )
        .all()
      const predsB = b.sqlite
        .prepare(
          'SELECT id, group_id, points_awarded, penalty_points, classified_points FROM predictions ORDER BY id',
        )
        .all()
      expect(predsA).toEqual(predsB)

      const lbA = a.sqlite
        .prepare(
          'SELECT group_id, user_id, total_points, exact_hits FROM leaderboard ORDER BY group_id, user_id',
        )
        .all()
      const lbB = b.sqlite
        .prepare(
          'SELECT group_id, user_id, total_points, exact_hits FROM leaderboard ORDER BY group_id, user_id',
        )
        .all()
      expect(lbA).toEqual(lbB)
    }
  })

  it('salvar o mesmo points_classified não recalcula palpites nem ranking', async () => {
    const { db } = setupGroupApi(3, 6)
    const executedSqls: string[] = []
    const trackedDb = new Proxy(db, {
      get(target, prop) {
        const value: unknown = Reflect.get(target, prop, target)
        if (prop === 'prepare') {
          return (sql: string) => {
            executedSqls.push(sql)
            return target.prepare(sql)
          }
        }
        return typeof value === 'function' ? value.bind(target) : value
      },
    })

    const env = {
      DB: trackedDb,
      JWT_SECRET: SECRET,
      BASE_URL: API,
      FRONTEND_URL: FRONT,
    } as Env
    const ctx = {
      waitUntil() {},
      passThroughOnException() {},
      props: {},
    } as unknown as ExecutionContext
    const token = await signJwt({ sub: 'owner', email: 'owner@test.com' }, SECRET, 3600)

    const res = await worker.fetch(
      new Request(`${API}/groups/g1`, {
        method: 'PATCH',
        headers: {
          Cookie: `session=${token}`,
          Origin: FRONT,
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '192.0.2.1',
        },
        body: JSON.stringify({ points_classified: 3 }),
      }),
      env,
      ctx,
    )

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ group: { id: 'g1', points_classified: 3 } })
    expect(executedSqls.some((sql) => sql.includes('UPDATE predictions SET classified_points'))).toBe(
      false,
    )
    expect(executedSqls.some((sql) => sql.includes('DELETE FROM leaderboard'))).toBe(false)
  })

  it('recusa PATCH /groups/:id com 429 antes de gravar quando o saldo diário de escrita não basta', async () => {
    const { sqlite, db } = setupGroupApi(2, 10)
    const env = {
      DB: db,
      JWT_SECRET: SECRET,
      BASE_URL: API,
      FRONTEND_URL: FRONT,
      D1_DAILY_ROWS_WRITTEN_PER_USER: '5',
    } as Env
    const ctx = {
      waitUntil() {},
      passThroughOnException() {},
      props: {},
    } as unknown as ExecutionContext
    const token = await signJwt({ sub: 'owner', email: 'owner@test.com' }, SECRET, 3600)

    const res = await worker.fetch(
      new Request(`${API}/groups/g1`, {
        method: 'PATCH',
        headers: {
          Cookie: `session=${token}`,
          Origin: FRONT,
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '192.0.2.1',
        },
        body: JSON.stringify({ points_classified: 5 }),
      }),
      env,
      ctx,
    )

    expect(res.status).toBe(429)
    expect(sqlite.prepare('SELECT points_classified FROM groups WHERE id = ?').get('g1')).toEqual({
      points_classified: 2,
    })
    const points = sqlite
      .prepare('SELECT DISTINCT classified_points FROM predictions WHERE group_id = ?')
      .all('g1')
    expect(points).toEqual([{ classified_points: 2 }])
  })
})
