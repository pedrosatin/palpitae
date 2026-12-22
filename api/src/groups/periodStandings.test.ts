/// <reference types="node" />
import type { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, it, vi } from 'vitest'
import worker from '../index'
import { signJwt } from '../auth/jwt'
import { leaderboardRebuildStatements } from '../matches/scoring'
import { createSqliteD1 } from '../testing/sqliteD1'
import type { Env } from '../types'
import {
  computePeriodStandings,
  getPeriodStandings,
  turnoCutRound,
  type PeriodStandingsResponse,
} from './periodStandings'

interface MatchSeed {
  start?: string
  round: string
  phase?: string | null
  status?: string
  scored?: boolean
}

const handles: DatabaseSync[] = []

afterEach(() => {
  for (const sqlite of handles.splice(0)) sqlite.close()
})

function monthRow(
  user_id: string,
  joined_at: string,
  overrides: Partial<{ turno_id: string | null; month_key: string | null; points: number; exacts: number }> = {},
) {
  return { user_id, joined_at, turno_id: null, month_key: null, points: 0, exacts: 0, ...overrides }
}

describe('turnoCutRound', () => {
  it.each([
    [38, 19],
    [19, 10],
    [3, 2],
    [2, 1],
  ])('%i rodadas cortam na %i', (last, cut) => {
    expect(turnoCutRound(last)).toBe(cut)
  })
})

describe('computePeriodStandings', () => {
  const JOINED = '2026-01-01T00:00:00Z'

  it('soma o mesmo membro num mês que cruza o corte do turno', () => {
    const rows = [
      monthRow('ana', JOINED, { turno_id: 'turno-1', month_key: '2026-06', points: 4, exacts: 1 }),
      monthRow('ana', JOINED, { turno_id: 'turno-2', month_key: '2026-06', points: 3, exacts: 0 }),
    ]

    const result = computePeriodStandings(rows, { cut_round: 19, last_round: 38 })

    expect(result.months).toEqual(['2026-06'])
    expect(result.standings['2026-06']).toEqual([{ user_id: 'ana', points: 7, exact_hits: 1 }])
    expect(result.standings['turno-1']).toEqual([{ user_id: 'ana', points: 4, exact_hits: 1 }])
    expect(result.standings['turno-2']).toEqual([{ user_id: 'ana', points: 3, exact_hits: 0 }])
  })

  it('completa turno e mês com os membros sem palpite, embaixo de quem pontuou', () => {
    const rows = [
      monthRow('ana', JOINED, { turno_id: 'turno-1', month_key: '2026-06', points: 5, exacts: 1 }),
      monthRow('bia', '2026-01-02T00:00:00Z'),
    ]

    const result = computePeriodStandings(rows, { cut_round: 2, last_round: 4 })

    expect(result.standings['turno-1']).toEqual([
      { user_id: 'ana', points: 5, exact_hits: 1 },
      { user_id: 'bia', points: 0, exact_hits: 0 },
    ])
    expect(result.standings['2026-06']).toEqual([
      { user_id: 'ana', points: 5, exact_hits: 1 },
      { user_id: 'bia', points: 0, exact_hits: 0 },
    ])
    expect(result.standings['turno-2']).toEqual([
      { user_id: 'ana', points: 0, exact_hits: 0 },
      { user_id: 'bia', points: 0, exact_hits: 0 },
    ])
  })

  it('ordena por pontos, exatos, entrada e user_id em comparação binária', () => {
    const rows = [
      monthRow('b', JOINED, { month_key: '2026-06', points: 5, exacts: 0 }),
      monthRow('Z', JOINED, { month_key: '2026-06', points: 5, exacts: 0 }),
      monthRow('a', JOINED, { month_key: '2026-06', points: 5, exacts: 0 }),
      monthRow('novo', '2026-05-05T00:00:00Z', { month_key: '2026-06', points: 5, exacts: 0 }),
      monthRow('exatos', JOINED, { month_key: '2026-06', points: 5, exacts: 2 }),
      monthRow('zero', JOINED),
    ]

    const result = computePeriodStandings(rows, null)

    expect(result.standings['2026-06'].map((row) => row.user_id)).toEqual([
      'exatos',
      'Z',
      'a',
      'b',
      'novo',
      'zero',
    ])
  })

  it('sem turno não devolve chave de turno e lista meses do mais novo ao mais antigo', () => {
    const rows = [
      monthRow('ana', JOINED, { month_key: '2026-04', points: 1, exacts: 0 }),
      monthRow('ana', JOINED, { month_key: '2026-11', points: 2, exacts: 0 }),
      monthRow('ana', JOINED, { month_key: '2026-06', points: 3, exacts: 0 }),
    ]

    const result = computePeriodStandings(rows, null)

    expect(result.turno).toBeNull()
    expect(Object.keys(result.standings).sort()).toEqual(['2026-04', '2026-06', '2026-11'])
    expect(result.months).toEqual(['2026-11', '2026-06', '2026-04'])
  })

  it('grupo sem palpite pontuado devolve turnos zerados e nenhum mês', () => {
    const result = computePeriodStandings([monthRow('ana', JOINED)], {
      cut_round: 19,
      last_round: 38,
    })

    expect(result.months).toEqual([])
    expect(result.standings['turno-1']).toEqual([{ user_id: 'ana', points: 0, exact_hits: 0 }])
    expect(result.standings['turno-2']).toEqual([{ user_id: 'ana', points: 0, exact_hits: 0 }])
  })
})

async function createFixture() {
  const { sqlite, db } = createSqliteD1()
  handles.push(sqlite)

  sqlite.exec(`
    INSERT INTO users (id, email, provider, provider_id, user_name) VALUES
      ('alice', 'alice@example.com', 'google', 'g-alice', 'Alice'),
      ('bob', 'bob@example.com', 'google', 'g-bob', 'Bob'),
      ('carol', 'carol@example.com', 'google', 'g-carol', 'Carol'),
      ('fora', 'fora@example.com', 'google', 'g-fora', 'Fora');

    DELETE FROM competitions;

    INSERT INTO competitions (id, name, slug, season, status, type, penalty_phases, visibility) VALUES
      ('comp-liga', 'Brasileirão 2026', 'brasileirao-2026', '2026', 'ongoing', 'league', '[]', 'public'),
      ('comp-copa', 'Copa 2026', 'copa-2026', '2026', 'ongoing', 'cup', '[]', 'public');

    INSERT INTO teams (id, name, short_name, slug) VALUES
      ('fla', 'Flamengo', 'FLA', 'flamengo'),
      ('pal', 'Palmeiras', 'PAL', 'palmeiras');

    INSERT INTO groups (id, name, competition_id, owner_user_id, invite_code) VALUES
      ('group-a', 'Bolão A', 'comp-liga', 'alice', 'AAAA-BBBB'),
      ('group-cup', 'Bolão Copa', 'comp-copa', 'alice', 'CCCC-DDDD');

    INSERT INTO group_members (id, group_id, user_id, joined_at) VALUES
      ('gm-a-alice', 'group-a', 'alice', '2026-01-01T00:00:00Z'),
      ('gm-a-bob', 'group-a', 'bob', '2026-01-02T00:00:00Z'),
      ('gm-a-carol', 'group-a', 'carol', '2026-01-03T00:00:00Z'),
      ('gm-c-alice', 'group-cup', 'alice', '2026-01-01T00:00:00Z');
  `)

  const env: Env = {
    DB: db,
    JWT_SECRET: 'test-period-standings-secret',
    ADMIN_EMAIL: 'admin@palpitae.com.br',
    GOOGLE_CLIENT_ID: 'cid',
    GOOGLE_CLIENT_SECRET: 'csec',
    BASE_URL: 'https://api.palpitae.com.br',
    FRONTEND_URL: 'https://palpitae.com.br',
    FOOTBALL_API_KEY: 'test-key',
    RESEND_API_KEY: 'test-resend',
  }

  const ctx = {
    waitUntil: vi.fn(),
    passThroughOnException: vi.fn(),
    props: {},
  } as unknown as ExecutionContext

  async function get(path: string, user: string | null) {
    const headers: Record<string, string> = { 'CF-Connecting-IP': '192.0.2.41' }
    if (user) {
      const token = await signJwt(
        { sub: user, email: `${user}@example.com`, jti: `jti-${user}` },
        env.JWT_SECRET,
        3600,
      )
      headers.Cookie = `session=${token}`
    }
    return worker.fetch(
      new Request(`https://api.palpitae.com.br${path}`, { method: 'GET', headers }),
      env,
      ctx,
    )
  }

  async function standings(user = 'alice', groupId = 'group-a') {
    const res = await get(`/groups/${groupId}/period-standings`, user)
    expect(res.status).toBe(200)
    return (await res.json()) as PeriodStandingsResponse
  }

  let nextMatch = 0
  function addMatch(seed: MatchSeed, competition = 'comp-liga'): string {
    nextMatch += 1
    const id = `m-${nextMatch}`
    const status = seed.status ?? 'finished'
    const scored = seed.scored ?? true
    sqlite
      .prepare(
        `INSERT INTO matches (
           id, competition_id, external_id, provider, home_team_id, away_team_id,
           start_time, status, round, phase, postponed, scored_at, home_score, away_score
         ) VALUES (?, ?, ?, 'football-data', 'fla', 'pal', ?, ?, ?, ?, 0, ?, 1, 0)`,
      )
      .run(
        id,
        competition,
        `ext-${nextMatch}`,
        seed.start ?? '2026-06-01T19:00:00Z',
        status,
        seed.round,
        seed.phase !== undefined ? seed.phase : 'REGULAR_SEASON',
        status === 'finished' && scored ? '2026-06-02T00:00:00Z' : null,
      )
    return id
  }

  function addPick(user: string, matchId: string, points: number, group = 'group-a') {
    sqlite
      .prepare(
        `INSERT INTO predictions (
           id, user_id, group_id, match_id, predicted_home_score, predicted_away_score,
           points_awarded, penalty_points, classified_points
         ) VALUES (?, ?, ?, ?, 1, 0, ?, 0, 0)`,
      )
      .run(`p-${user}-${matchId}`, user, group, matchId, points)
  }

  function ban(user: string, group = 'group-a') {
    sqlite
      .prepare(`INSERT INTO group_bans (group_id, user_id) VALUES (?, ?)`)
      .run(group, user)
  }

  return { sqlite, db, get, standings, addMatch, addPick, ban }
}

describe('GET /groups/:id/period-standings', () => {
  it('agrega turno e mês dos palpites já pontuados numa liga', async () => {
    const fx = await createFixture()

    const round1 = fx.addMatch({ round: '1', start: '2026-06-15T19:00:00Z' })
    const round5 = fx.addMatch({ round: '5', start: '2026-06-16T19:00:00Z' })
    const round19 = fx.addMatch({ round: '19', start: '2026-06-17T19:00:00Z' })
    const round20 = fx.addMatch({ round: '20', start: '2026-06-18T19:00:00Z' })
    const round38 = fx.addMatch({ round: '38', start: '2026-06-19T19:00:00Z' })
    fx.addPick('alice', round1, 3)
    fx.addPick('alice', round5, 1)
    fx.addPick('alice', round19, 3)
    fx.addPick('bob', round20, 1)
    fx.addPick('bob', round38, 1)

    const body = await fx.standings()

    expect(body.turno).toEqual({ cut_round: 19, last_round: 38 })
    expect(body.months).toEqual(['2026-06'])
    expect(body.standings['turno-1']).toEqual([
      { user_id: 'alice', points: 7, exact_hits: 2 },
      { user_id: 'bob', points: 0, exact_hits: 0 },
      { user_id: 'carol', points: 0, exact_hits: 0 },
    ])
    expect(body.standings['turno-2']).toEqual([
      { user_id: 'bob', points: 2, exact_hits: 0 },
      { user_id: 'alice', points: 0, exact_hits: 0 },
      { user_id: 'carol', points: 0, exact_hits: 0 },
    ])
    expect(body.standings['2026-06']).toEqual([
      { user_id: 'alice', points: 7, exact_hits: 2 },
      { user_id: 'bob', points: 2, exact_hits: 0 },
      { user_id: 'carol', points: 0, exact_hits: 0 },
    ])
  })

  it('usa o mês de Brasília: jogo às 01:30Z do dia 1º conta no mês anterior', async () => {
    const fx = await createFixture()

    const november = fx.addMatch({ round: '30', start: '2026-11-28T20:00:00Z' })
    const utcDecember = fx.addMatch({ round: '31', start: '2026-12-01T01:30:00Z' })
    const december = fx.addMatch({ round: '32', start: '2026-12-10T20:00:00Z' })
    fx.addPick('alice', november, 1)
    fx.addPick('alice', utcDecember, 1)
    fx.addPick('alice', december, 1)

    const body = await fx.standings()

    expect(body.months).toEqual(['2026-12', '2026-11'])
    expect(body.standings['2026-11']).toHaveLength(3)
    expect(body.standings['2026-11'][0]).toEqual({ user_id: 'alice', points: 2, exact_hits: 0 })
    expect(body.standings['2026-12'][0]).toEqual({ user_id: 'alice', points: 1, exact_hits: 0 })
  })

  it('jogo de mata-mata com rodada numérica conta no mês e não entra no turno', async () => {
    const fx = await createFixture()

    const round1 = fx.addMatch({ round: '1', start: '2026-06-01T20:00:00Z' })
    fx.addMatch({ round: '38', start: '2026-06-02T20:00:00Z' })
    const knockout = fx.addMatch({
      round: '40',
      phase: 'QUARTER_FINALS',
      start: '2026-07-01T20:00:00Z',
    })
    fx.addPick('alice', round1, 1)
    fx.addPick('alice', knockout, 3)

    const body = await fx.standings()

    expect(body.turno).toEqual({ cut_round: 19, last_round: 38 })
    expect(body.standings['turno-1'][0]).toEqual({ user_id: 'alice', points: 1, exact_hits: 0 })
    expect(body.standings['turno-2'][0]).toEqual({ user_id: 'alice', points: 0, exact_hits: 0 })
    expect(body.standings['2026-07'][0]).toEqual({ user_id: 'alice', points: 3, exact_hits: 1 })
  })

  it('copa sem rodada linear não devolve turno, mas segue agregando por mês', async () => {
    const fx = await createFixture()

    const march1 = fx.addMatch(
      { round: '1', phase: 'GROUP_STAGE', start: '2026-03-05T20:00:00Z' },
      'comp-copa',
    )
    const march2 = fx.addMatch(
      { round: '2', phase: 'GROUP_STAGE', start: '2026-03-12T20:00:00Z' },
      'comp-copa',
    )
    fx.addPick('alice', march1, 3, 'group-cup')
    fx.addPick('alice', march2, 0, 'group-cup')

    const body = await fx.standings('alice', 'group-cup')

    expect(body.turno).toBeNull()
    expect(Object.keys(body.standings)).toEqual(['2026-03'])
    expect(body.standings['2026-03']).toEqual([{ user_id: 'alice', points: 3, exact_hits: 1 }])
  })

  it('liga com calendário mas sem palpite pontuado devolve turnos zerados e nenhum mês', async () => {
    const fx = await createFixture()

    for (const round of ['1', '2', '3']) fx.addMatch({ round })
    const body = await fx.standings()

    expect(body.turno).toEqual({ cut_round: 2, last_round: 3 })
    expect(body.months).toEqual([])
    expect(body.standings['turno-1']).toEqual([
      { user_id: 'alice', points: 0, exact_hits: 0 },
      { user_id: 'bob', points: 0, exact_hits: 0 },
      { user_id: 'carol', points: 0, exact_hits: 0 },
    ])
    expect(body.standings['turno-2']).toEqual([
      { user_id: 'alice', points: 0, exact_hits: 0 },
      { user_id: 'bob', points: 0, exact_hits: 0 },
      { user_id: 'carol', points: 0, exact_hits: 0 },
    ])
  })

  it('jogo encerrado sem apuração não vira mês nem ponto', async () => {
    const fx = await createFixture()

    fx.addMatch({ round: '1', start: '2026-08-19T20:00:00Z' })
    const unscored = fx.addMatch({ round: '10', start: '2026-08-20T20:00:00Z', scored: false })
    fx.addPick('alice', unscored, 0)

    const body = await fx.standings()

    expect(body.months).toEqual([])
    expect(body.standings['turno-1'][0]).toEqual({ user_id: 'alice', points: 0, exact_hits: 0 })
  })

  it.each([
    ['com todos os jogos apurados', ''],
    ['durante a reapuração', 'UPDATE matches SET scored_at = NULL'],
    ['com um jogo reaberto', "UPDATE matches SET scored_at = NULL, status = 'live' WHERE round = '1'"],
  ])('turno 1 mais turno 2 bate com o ranking da temporada %s', async (_when, change) => {
    const fx = await createFixture()
    const round1 = fx.addMatch({ round: '1', start: '2026-06-15T19:00:00Z' })
    const round19 = fx.addMatch({ round: '19', start: '2026-07-17T19:00:00Z' })
    const round38 = fx.addMatch({ round: '38', start: '2026-12-01T19:00:00Z' })
    fx.addPick('alice', round1, 3)
    fx.addPick('alice', round19, 1)
    fx.addPick('alice', round38, 3)
    fx.addPick('bob', round1, 1)
    fx.sqlite.exec("UPDATE predictions SET multiplier = 2 WHERE match_id = 'm-1'")
    await fx.db.batch(leaderboardRebuildStatements(fx.db, ['group-a']))
    if (change) fx.sqlite.exec(change)

    const { standings } = await fx.standings()
    const season = fx.sqlite
      .prepare('SELECT user_id, total_points, exact_hits FROM leaderboard ORDER BY user_id')
      .all()
      .map((row) => ({ ...row }))
    const periods = ['alice', 'bob'].map((user) => {
      const rows = ['turno-1', 'turno-2'].map(
        (turno) => standings[turno].find((row) => row.user_id === user)!,
      )
      return {
        user_id: user,
        total_points: rows[0].points + rows[1].points,
        exact_hits: rows[0].exact_hits + rows[1].exact_hits,
      }
    })

    expect(periods).toEqual(season)
    expect(season[0]).toMatchObject({ total_points: 10, exact_hits: 2 })
  })

  it('jogo remarcado para outro mês leva os pontos junto', async () => {
    const fx = await createFixture()
    const match = fx.addMatch({ round: '1', start: '2026-06-28T19:00:00Z' })
    fx.addPick('alice', match, 3)
    fx.sqlite.prepare("UPDATE matches SET start_time = '2026-07-05T19:00:00Z' WHERE id = ?").run(match)

    const body = await fx.standings()

    expect(body.months).toEqual(['2026-07'])
    expect(body.standings['2026-07'][0]).toEqual({ user_id: 'alice', points: 3, exact_hits: 1 })
  })

  it('o corte do turno acompanha a maior rodada publicada', async () => {
    const fx = await createFixture()
    fx.addMatch({ round: '1' })
    fx.addMatch({ round: '10' })
    expect((await fx.standings()).turno).toEqual({ cut_round: 5, last_round: 10 })

    fx.addMatch({ round: '38' })
    expect((await fx.standings()).turno).toEqual({ cut_round: 19, last_round: 38 })
  })

  it('membro banido fica de fora e placar corrigido muda o recorte na leitura seguinte', async () => {
    const fx = await createFixture()

    const round1 = fx.addMatch({ round: '1', start: '2026-06-19T20:00:00Z' })
    fx.addMatch({ round: '38', start: '2026-06-20T20:00:00Z' })
    fx.addPick('bob', round1, 3)
    fx.ban('bob')

    let body = await fx.standings()
    expect(body.standings['turno-1'].map((row) => row.user_id)).toEqual(['alice', 'carol'])
    expect(body.standings['turno-2'].map((row) => row.user_id)).toEqual(['alice', 'carol'])

    fx.sqlite.prepare(`DELETE FROM group_bans WHERE user_id = 'bob'`).run()
    fx.sqlite
      .prepare(`UPDATE predictions SET points_awarded = 1 WHERE id = ?`)
      .run(`p-bob-${round1}`)

    body = await fx.standings()
    expect(body.standings['turno-1'][0]).toEqual({ user_id: 'bob', points: 1, exact_hits: 0 })
    expect(body.standings['turno-2'][0].user_id).toBe('alice')
  })

  it('quem não é membro do grupo recebe 404', async () => {
    const fx = await createFixture()

    const res = await fx.get('/groups/group-a/period-standings', 'fora')

    expect(res.status).toBe(404)
  })
})

describe('getPeriodStandings', () => {
  it('liga com uma rodada linear só não define turno', async () => {
    const fx = await createFixture()

    fx.addMatch({ round: '1' })
    const body = await getPeriodStandings(fx.db, 'group-a')

    expect(body.turno).toBeNull()
    expect(Object.keys(body.standings)).toEqual([])
  })
})
