/// <reference types="node" />
import type { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { POLLER_AND_DRAIN_CRON } from '../crons'
import worker from '../index'
import { D1_CALLS_PER_INVOCATION, limitD1Calls } from '../testing/d1CallLimit'
import { createSqliteD1 } from '../testing/sqliteD1'
import type { Env } from '../types'
import { scoreUnprocessedMatches } from './scoring'
import { syncFixtures } from './sync'

/**
 * Pontuação sob o limite de 50 chamadas por invocação do plano Free. O cron de
 * resultados roda inteiro (`scheduled`: limpeza, planejamento, sync, fallback e
 * pontuação) sobre o SQLite em memória. As chamadas ao D1 e os `fetch` aos
 * provedores somam na mesma conta, e a chamada 51 é rejeitada. Antes, uma competição com cerca de 4,7 mil palpites passava do
 * limite em todo ciclo, nenhum jogo recebia `scored_at` e a outra competição do
 * mesmo ciclo também ficava sem pontuação.
 */

const KICKOFF = '2026-11-08T15:30:00Z'
const NOW = Date.parse(KICKOFF) + 120 * 60_000
const TICK_MS = 30 * 60_000

type Competition = { code: string; id: number; name: string }
const BIG: Competition = { code: 'PPL', id: 2017, name: 'Primeira Liga' }
const SMALL: Competition = { code: 'PD', id: 2014, name: 'La Liga' }

type Seed = Competition & { matches: number; groups: number; members: number }

function fdMatches(comp: Seed, finished: boolean) {
  return Array.from({ length: comp.matches }, (_, i) => {
    const team = (n: number) => ({
      id: comp.id * 1000 + n,
      name: `Time ${comp.code} ${n}`,
      shortName: `Time ${comp.code} ${n}`,
      tla: 'TIM',
    })
    return {
      id: comp.id * 1000 + i,
      utcDate: KICKOFF,
      status: finished ? 'FINISHED' : 'TIMED',
      matchday: 10,
      stage: 'REGULAR_SEASON',
      group: null,
      homeTeam: team(2 * i),
      awayTeam: team(2 * i + 1),
      score: {
        duration: 'REGULAR',
        fullTime: finished ? { home: i % 3, away: i % 2 } : { home: null, away: null },
      },
    }
  })
}

type Provider = {
  finished: boolean
  failing: boolean
  requests: number
  onFetch?: () => void
}

function stubProvider(seeds: Seed[]) {
  const provider: Provider = { finished: false, failing: false, requests: 0 }
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string | URL | Request) => {
      provider.onFetch?.()
      const url = new URL(String(input))
      if (url.hostname !== 'api.football-data.org') return Response.json({ events: [] })
      provider.requests += 1
      if (provider.failing) return new Response('erro interno', { status: 500 })
      // O sync manual pede pelo código; o poller, pelo id da competição no provedor.
      const comp = seeds.find((seed) =>
        [seed.code, String(seed.id)].some((key) => url.pathname.includes(`/competitions/${key}/`)),
      )
      if (!comp) return Response.json({ matches: [] })
      return Response.json({
        competition: { id: comp.id, code: comp.code, name: comp.name },
        matches: fdMatches(comp, provider.finished),
      })
    }),
  )
  return provider
}

const handles: DatabaseSync[] = []

beforeEach(() => {
  vi.spyOn(console, 'info').mockImplementation(() => {})
})

afterEach(() => {
  for (const sqlite of handles.splice(0)) sqlite.close()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

async function seedDatabase(seeds: Seed[]) {
  const { sqlite, db } = createSqliteD1()
  handles.push(sqlite)
  const ids: Record<string, string> = {}
  for (const seed of seeds) {
    const synced = await syncFixtures({
      competitionCode: seed.code,
      season: 2026,
      db,
      apiKey: 'test',
    })
    const compId = synced.competitionId
    ids[seed.code] = compId
    const code = seed.code
    sqlite.exec(`
      CREATE TEMP TABLE seed_g AS
        WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ${seed.groups})
        SELECT i FROM n;
      CREATE TEMP TABLE seed_u AS
        WITH RECURSIVE n(j) AS (SELECT 1 UNION ALL SELECT j + 1 FROM n WHERE j < ${seed.members})
        SELECT j FROM n;
      INSERT INTO users (id, email, provider, provider_id)
        SELECT 'u-${code}-' || i || '-' || j, 'u-${code}-' || i || '-' || j || '@example.test',
               'google', 'g-${code}-' || i || '-' || j
          FROM seed_g, seed_u;
      INSERT INTO groups (id, name, competition_id, owner_user_id, invite_code, points_exact, points_winner)
        SELECT 'g-${code}-' || i, 'Bolão ' || i, '${compId}', 'u-${code}-' || i || '-1',
               'INV-${code}-' || i,
               CASE WHEN i % 5 = 0 THEN 5 ELSE 3 END, CASE WHEN i % 5 = 0 THEN 2 ELSE 1 END
          FROM seed_g;
      INSERT INTO group_members (id, group_id, user_id)
        SELECT 'gm-${code}-' || i || '-' || j, 'g-${code}-' || i, 'u-${code}-' || i || '-' || j
          FROM seed_g, seed_u;
      INSERT INTO predictions (id, user_id, group_id, match_id, predicted_home_score, predicted_away_score)
        SELECT 'p-' || m.external_id || '-' || i || '-' || j, 'u-${code}-' || i || '-' || j,
               'g-${code}-' || i, m.id,
               (i + j + CAST(m.external_id AS INTEGER)) % 3,
               (i * j + CAST(m.external_id AS INTEGER)) % 2
          FROM matches m, seed_g, seed_u
         WHERE m.competition_id = '${compId}';
      DROP TABLE seed_g;
      DROP TABLE seed_u;
    `)
  }
  return { sqlite, db, ids }
}

type AePoint = { blobs: string[]; doubles: number[] }

function makeEnv(db: D1Database) {
  const writeDataPoint = vi.fn()
  const env = {
    DB: db,
    AE: { writeDataPoint },
    EVENTS: {},
    FOOTBALL_API_KEY: 'test',
    FRONTEND_URL: 'http://localhost:5173',
    JWT_SECRET: 'jwt-secret',
    PROXY_SHARED_SECRET: 'proxy-secret',
    BASE_URL: 'https://api.example.test',
    CF_ACCOUNT_ID: 'account',
    AE_SQL_TOKEN: 'token',
  } as unknown as Env
  const events = (type: string): AePoint[] =>
    writeDataPoint.mock.calls
      .map(([point]) => point as AePoint)
      .filter((point) => point.blobs[0] === type)
      .map((point) => ({ blobs: point.blobs.slice(1), doubles: point.doubles }))
  return { env, events, clearEvents: () => writeDataPoint.mockClear() }
}

async function runCycle(env: Env, now: number): Promise<string[]> {
  const pending: Promise<unknown>[] = []
  const ctx = {
    waitUntil: (promise: Promise<unknown>) => void pending.push(promise),
  } as unknown as ExecutionContext
  const controller = { cron: POLLER_AND_DRAIN_CRON, scheduledTime: now } as ScheduledController
  await worker.scheduled!(controller, env, ctx)
  const settled = await Promise.allSettled(pending)
  return settled.flatMap((result) =>
    result.status === 'rejected'
      ? [String((result.reason as Error)?.message ?? result.reason)]
      : [],
  )
}

function unscoredMatches(sqlite: DatabaseSync, competitionId: string): number {
  const row = sqlite
    .prepare(`SELECT COUNT(*) AS n FROM matches WHERE competition_id = ? AND scored_at IS NULL`)
    .get(competitionId) as { n: number }
  return row.n
}

function scoredAt(sqlite: DatabaseSync): Record<string, string> {
  const rows = sqlite
    .prepare(`SELECT external_id, scored_at FROM matches WHERE scored_at IS NOT NULL`)
    .all() as { external_id: string; scored_at: string }[]
  return Object.fromEntries(rows.map((row) => [row.external_id, row.scored_at]))
}

function readScores(sqlite: DatabaseSync) {
  return {
    matches: sqlite
      .prepare(
        `SELECT external_id, scored_at IS NOT NULL AS scored FROM matches ORDER BY external_id`,
      )
      .all(),
    predictions: sqlite
      .prepare(
        `SELECT id, points_awarded, penalty_points, classified_points FROM predictions ORDER BY id`,
      )
      .all(),
    ranking: sqlite
      .prepare(
        `SELECT group_id, user_id, total_points, exact_hits FROM leaderboard
          ORDER BY group_id, user_id`,
      )
      .all(),
  }
}

async function scoreWithoutLimit(seeds: Seed[], provider: Provider) {
  provider.onFetch = undefined
  provider.failing = false
  provider.finished = false
  const control = await seedDatabase(seeds)
  provider.finished = true
  for (const seed of seeds) {
    await syncFixtures({ competitionCode: seed.code, season: 2026, db: control.db, apiKey: 'test' })
    await scoreUnprocessedMatches(control.ids[seed.code], control.db)
  }
  return readScores(control.sqlite)
}

describe('cron de resultados com 50 chamadas por invocação', () => {
  it('competição com 5 mil palpites termina em ciclos sucessivos e a pequena é pontuada no primeiro', async () => {
    const seeds: Seed[] = [
      { ...BIG, matches: 40, groups: 25, members: 5 },
      { ...SMALL, matches: 1, groups: 1, members: 3 },
    ]
    const provider = stubProvider(seeds)
    const { sqlite, db, ids } = await seedDatabase(seeds)
    expect(sqlite.prepare(`SELECT COUNT(*) AS n FROM predictions`).get()).toEqual({ n: 5003 })
    provider.finished = true

    const limited = limitD1Calls(db)
    provider.onFetch = limited.chargeFetch
    const { env } = makeEnv(limited.db)
    const pendingAfterCycle: number[] = []
    let scoredInFirstCycle: Record<string, string> = {}
    for (let cycle = 0; cycle < 6; cycle++) {
      limited.startInvocation()
      const failures = await runCycle(env, NOW + cycle * TICK_MS)

      expect(failures).toEqual([])
      expect(limited.calls()).toBeLessThanOrEqual(D1_CALLS_PER_INVOCATION)
      pendingAfterCycle.push(unscoredMatches(sqlite, ids.PPL))
      if (cycle === 0) {
        expect(unscoredMatches(sqlite, ids.PD)).toBe(0)
        expect(
          sqlite.prepare(`SELECT COUNT(*) AS n FROM leaderboard WHERE group_id = 'g-PD-1'`).get(),
        ).toEqual({ n: 3 })
        scoredInFirstCycle = scoredAt(sqlite)
      }
      if (pendingAfterCycle[cycle] === 0) break
    }

    expect(pendingAfterCycle[0]).toBeGreaterThan(0)
    expect(pendingAfterCycle[0]).toBeLessThan(40)
    expect(pendingAfterCycle.at(-1)).toBe(0)
    expect(scoredAt(sqlite)).toMatchObject(scoredInFirstCycle)

    const unlimited = await scoreWithoutLimit(seeds, provider)
    expect(readScores(sqlite)).toEqual(unlimited)
  })

  it('rodada de 10 jogos com 471 grupos (4,7 mil palpites) é pontuada inteira no primeiro ciclo', async () => {
    const seeds: Seed[] = [
      { ...BIG, matches: 10, groups: 471, members: 1 },
      { ...SMALL, matches: 1, groups: 1, members: 3 },
    ]
    const provider = stubProvider(seeds)
    const { sqlite, db, ids } = await seedDatabase(seeds)
    provider.finished = true

    const limited = limitD1Calls(db)
    provider.onFetch = limited.chargeFetch
    const failures = await runCycle(makeEnv(limited.db).env, NOW)

    expect(failures).toEqual([])
    expect(limited.calls()).toBeLessThanOrEqual(D1_CALLS_PER_INVOCATION)
    expect(unscoredMatches(sqlite, ids.PPL)).toBe(0)
    expect(unscoredMatches(sqlite, ids.PD)).toBe(0)

    const unlimited = await scoreWithoutLimit(seeds, provider)
    expect(readScores(sqlite)).toEqual(unlimited)
  })

  it('erro na pontuação de uma competição fica registrado e não impede a outra; o jogo que segue pendente vira evento', async () => {
    const seeds: Seed[] = [
      { ...BIG, matches: 2, groups: 1, members: 2 },
      { ...SMALL, matches: 1, groups: 1, members: 3 },
    ]
    const provider = stubProvider(seeds)
    const { sqlite, db, ids } = await seedDatabase(seeds)
    provider.finished = true
    vi.spyOn(console, 'error').mockImplementation(() => {})
    sqlite.exec(`
      CREATE TEMP TRIGGER pontuacao_quebrada BEFORE UPDATE OF points_awarded ON predictions
        WHEN OLD.group_id = 'g-PPL-1'
        BEGIN SELECT RAISE(ABORT, 'D1_ERROR: disco cheio'); END;
    `)
    const limited = limitD1Calls(db)
    provider.onFetch = limited.chargeFetch
    const { env, events, clearEvents } = makeEnv(limited.db)

    expect(await runCycle(env, NOW)).toEqual(['D1_ERROR: disco cheio'])
    expect(unscoredMatches(sqlite, ids.PD)).toBe(0)
    expect(unscoredMatches(sqlite, ids.PPL)).toBe(2)
    expect(events('match_scoring_error')).toEqual([
      { blobs: [ids.PPL, 'D1_ERROR: disco cheio'], doubles: [] },
    ])
    expect(events('poller_run').map((point) => point.blobs)).toEqual([['error']])
    expect(events('match_unscored')).toEqual([])

    clearEvents()
    limited.startInvocation()
    expect(await runCycle(env, NOW + TICK_MS)).toEqual(['D1_ERROR: disco cheio'])
    expect(events('match_unscored')).toEqual([{ blobs: [ids.PPL], doubles: [2, 150] }])

    sqlite.exec(`DROP TRIGGER pontuacao_quebrada`)
    clearEvents()
    limited.startInvocation()
    expect(await runCycle(env, NOW + 2 * TICK_MS)).toEqual([])
    expect(unscoredMatches(sqlite, ids.PPL)).toBe(0)
    expect(events('match_unscored')).toEqual([])
    expect(events('poller_run').map((point) => point.blobs)).toEqual([['ok']])
  })

  it('competição que parou no orçamento é pontuada depois das 24 h, em tick sem jogo na janela', async () => {
    const seeds: Seed[] = [{ ...BIG, matches: 40, groups: 25, members: 5 }]
    const provider = stubProvider(seeds)
    const { sqlite, db, ids } = await seedDatabase(seeds)
    provider.finished = true
    const limited = limitD1Calls(db)
    provider.onFetch = limited.chargeFetch
    const { env } = makeEnv(limited.db)

    expect(await runCycle(env, NOW)).toEqual([])
    const pendingAfterFirst = unscoredMatches(sqlite, ids.PPL)
    expect(pendingAfterFirst).toBeGreaterThan(0)

    const later = NOW + 25 * 60 * 60_000
    const requestsBefore = provider.requests
    const pending: number[] = []
    for (let cycle = 0; cycle < 6; cycle++) {
      limited.startInvocation()
      expect(await runCycle(env, later + cycle * TICK_MS)).toEqual([])
      expect(limited.calls()).toBeLessThanOrEqual(D1_CALLS_PER_INVOCATION)
      pending.push(unscoredMatches(sqlite, ids.PPL))
      if (pending.at(-1) === 0) break
    }

    expect(provider.requests).toBe(requestsBefore)
    expect(pending[0]).toBeLessThan(pendingAfterFirst)
    expect(pending.at(-1)).toBe(0)
    expect(readScores(sqlite)).toEqual(await scoreWithoutLimit(seeds, provider))
  })

  it('competição pendente é pontuada no tick em que o sync dela falha', async () => {
    const seeds: Seed[] = [{ ...BIG, matches: 40, groups: 25, members: 5 }]
    const provider = stubProvider(seeds)
    const { sqlite, db, ids } = await seedDatabase(seeds)
    provider.finished = true
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const limited = limitD1Calls(db)
    provider.onFetch = limited.chargeFetch
    const { env, events, clearEvents } = makeEnv(limited.db)

    expect(await runCycle(env, NOW)).toEqual([])
    const pendingAfterFirst = unscoredMatches(sqlite, ids.PPL)
    expect(pendingAfterFirst).toBeGreaterThan(0)

    provider.failing = true
    clearEvents()
    limited.startInvocation()
    expect(await runCycle(env, NOW + TICK_MS)).toEqual([])

    expect(limited.calls()).toBeLessThanOrEqual(D1_CALLS_PER_INVOCATION)
    expect(events('football_api_error')).not.toEqual([])
    expect(unscoredMatches(sqlite, ids.PPL)).toBeLessThan(pendingAfterFirst)
  })
})

describe('scoreUnprocessedMatches com teto de chamadas', () => {
  /**
   * Mata-mata: ida Flamengo 1-0 e volta Palmeiras 0-0, as duas já pontuadas com o
   * Flamengo classificado. A ida é corrigida para 0-1 (classifica o Palmeiras) e
   * volta a ficar sem `scored_at`. Ana palpitou o Flamengo, Beto o Palmeiras; o
   * classificado vale 2 pontos na volta. Três jogos de liga com 200 palpites cada
   * também esperam pontuação.
   */
  function setupTieAndLeague() {
    const { sqlite, db } = createSqliteD1()
    handles.push(sqlite)
    sqlite.exec(`
      INSERT INTO competitions (id, name, slug, external_id, provider, season, status)
        VALUES ('c1', 'Copa', 'copa', '9901', 'football-data', '2026', 'ongoing');
      INSERT INTO teams (id, name, slug, external_id, provider) VALUES
        ('t-fla', 'Flamengo', 'flamengo', '101', 'football-data'),
        ('t-pal', 'Palmeiras', 'palmeiras', '102', 'football-data');
      INSERT INTO matches (id, competition_id, external_id, provider, home_team_id, away_team_id,
          start_time, status, home_score, away_score, phase, round, leg, scored_at) VALUES
        ('leg1', 'c1', 'e1', 'football-data', 't-fla', 't-pal', '2026-08-10T22:00:00Z',
          'finished', 0, 1, 'LAST_16', 'LAST_16', 1, NULL),
        ('leg2', 'c1', 'e2', 'football-data', 't-pal', 't-fla', '2026-08-17T22:00:00Z',
          'finished', 0, 0, 'LAST_16', 'LAST_16', 2, '2026-08-18T00:00:00Z'),
        ('liga1', 'c1', 'e3', 'football-data', 't-fla', 't-pal', '2026-08-20T22:00:00Z',
          'finished', 1, 0, 'REGULAR_SEASON', '1', NULL, NULL),
        ('liga2', 'c1', 'e4', 'football-data', 't-fla', 't-pal', '2026-08-21T22:00:00Z',
          'finished', 1, 0, 'REGULAR_SEASON', '2', NULL, NULL),
        ('liga3', 'c1', 'e5', 'football-data', 't-fla', 't-pal', '2026-08-22T22:00:00Z',
          'finished', 1, 0, 'REGULAR_SEASON', '3', NULL, NULL);
      WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 200)
      INSERT INTO users (id, email, provider, provider_id)
        SELECT printf('u%03d', i), printf('u%03d@example.test', i), 'google', printf('g%03d', i)
          FROM n;
      INSERT INTO groups (id, name, competition_id, owner_user_id, invite_code, points_classified)
        VALUES ('g1', 'Bolão', 'c1', 'u001', 'INV1', 2);
      INSERT INTO group_members (id, group_id, user_id) SELECT id, 'g1', id FROM users;
      INSERT INTO predictions (id, user_id, group_id, match_id, predicted_home_score,
          predicted_away_score, points_awarded, classified_points) VALUES
        ('a1', 'u001', 'g1', 'leg1', 1, 0, 3, 0), ('a2', 'u001', 'g1', 'leg2', 0, 0, 3, 2),
        ('b1', 'u002', 'g1', 'leg1', 0, 1, 0, 0), ('b2', 'u002', 'g1', 'leg2', 0, 0, 3, 0);
      INSERT INTO predictions (id, user_id, group_id, match_id, predicted_home_score, predicted_away_score)
        SELECT m.id || '-' || u.id, u.id, 'g1', m.id, 1, 0
          FROM matches m, users u WHERE m.id LIKE 'liga%';
    `)
    return { sqlite, db }
  }

  const classified = (sqlite: DatabaseSync) =>
    sqlite
      .prepare(`SELECT id, classified_points FROM predictions WHERE match_id = 'leg2' ORDER BY id`)
      .all()
  const scoredIds = (sqlite: DatabaseSync) =>
    (
      sqlite.prepare(`SELECT id FROM matches WHERE scored_at IS NOT NULL ORDER BY id`).all() as {
        id: string
      }[]
    ).map((row) => row.id)

  it('para quando a próxima gravação não cabe e repontua a volta junto com a ida corrigida', async () => {
    const { sqlite, db } = setupTieAndLeague()
    const counted = limitD1Calls(db, null)

    const first = await scoreUnprocessedMatches('c1', counted.db, 4)

    expect(first).toEqual({ scored: 3, complete: false })
    expect(counted.calls()).toBeLessThanOrEqual(4)
    expect(scoredIds(sqlite)).toEqual(['leg1', 'leg2', 'liga1'])
    expect(classified(sqlite)).toEqual([
      { id: 'a2', classified_points: 0 },
      { id: 'b2', classified_points: 2 },
    ])
    expect(
      sqlite
        .prepare(`SELECT user_id, total_points FROM leaderboard ORDER BY user_id LIMIT 2`)
        .all(),
    ).toEqual([
      { user_id: 'u001', total_points: 3 + 3 },
      { user_id: 'u002', total_points: 3 + 3 + 3 + 2 },
    ])

    const second = await scoreUnprocessedMatches('c1', db)

    expect(second).toEqual({ scored: 2, complete: true })
    expect(scoredIds(sqlite)).toEqual(['leg1', 'leg2', 'liga1', 'liga2', 'liga3'])
    expect(classified(sqlite)).toEqual([
      { id: 'a2', classified_points: 0 },
      { id: 'b2', classified_points: 2 },
    ])
  })

  it('sem chamadas para planejar e gravar uma vez, não consulta o D1', async () => {
    const { sqlite, db } = setupTieAndLeague()
    const counted = limitD1Calls(db, null)

    const outcome = await scoreUnprocessedMatches('c1', counted.db, 3)

    expect(outcome).toEqual({ scored: 0, complete: false })
    expect(counted.calls()).toBe(0)
    expect(scoredIds(sqlite)).toEqual(['leg2'])
  })

  it('o ranking bate com a soma dos palpites depois de cada gravação, também com execuções simultâneas', async () => {
    const { sqlite, db } = setupTieAndLeague()
    const RANKING = `SELECT group_id, user_id, SUM(points_awarded + penalty_points + classified_points) AS total_points,
      SUM(CASE WHEN points_awarded = 3 THEN 1 ELSE 0 END) AS exact_hits
      FROM predictions GROUP BY group_id, user_id ORDER BY group_id, user_id`
    sqlite.exec(`INSERT INTO leaderboard (group_id, user_id, total_points, exact_hits)
      SELECT group_id, user_id, SUM(points_awarded + penalty_points + classified_points),
        SUM(CASE WHEN points_awarded = 3 THEN 1 ELSE 0 END)
      FROM predictions GROUP BY group_id, user_id`)
    const checked: unknown[] = []
    const watched = new Proxy(db, {
      get(target, prop) {
        const value: unknown = Reflect.get(target, prop, target)
        if (prop !== 'batch') return typeof value === 'function' ? value.bind(target) : value
        return async (statements: D1PreparedStatement[]) => {
          const result = await target.batch(statements)
          checked.push(
            sqlite
              .prepare(`SELECT group_id, user_id, total_points, exact_hits FROM leaderboard ORDER BY group_id, user_id`)
              .all(),
          )
          expect(checked.at(-1)).toEqual(sqlite.prepare(RANKING).all())
          return result
        }
      },
    })

    const runs = await Promise.all([
      scoreUnprocessedMatches('c1', watched, 6),
      scoreUnprocessedMatches('c1', watched, 6),
    ])
    await scoreUnprocessedMatches('c1', watched)

    expect(runs.some((run) => run.scored > 0)).toBe(true)
    expect(checked.length).toBeGreaterThan(3)
  })

  it('recompõe também o grupo que só aparece numa gravação anterior à última', async () => {
    const { sqlite, db } = setupTieAndLeague()
    sqlite.exec(`
      INSERT INTO groups (id, name, competition_id, owner_user_id, invite_code)
        VALUES ('g2', 'Outro', 'c1', 'u002', 'INV2');
      INSERT INTO group_members (id, group_id, user_id) VALUES ('g2-u002', 'g2', 'u002');
      INSERT INTO predictions (id, user_id, group_id, match_id, predicted_home_score, predicted_away_score)
        VALUES ('x1', 'u002', 'g2', 'liga1', 1, 0);
      INSERT INTO leaderboard (group_id, user_id, total_points, exact_hits) VALUES ('g2', 'u002', 99, 0);
    `)

    expect(await scoreUnprocessedMatches('c1', db)).toEqual({ scored: 5, complete: true })

    expect(
      sqlite.prepare(`SELECT total_points, exact_hits FROM leaderboard WHERE group_id = 'g2'`).all(),
    ).toEqual([{ total_points: 3, exact_hits: 1 }])
  })
})
