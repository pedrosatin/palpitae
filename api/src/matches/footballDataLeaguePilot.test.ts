/// <reference types="node" />
import type { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { signJwt } from '../auth/jwt'
import worker from '../index'
import { createSqliteD1 } from '../testing/sqliteD1'
import type { Env } from '../types'
import { FOOTBALL_DATA_TO_ESPN } from './espnFallback'

const JWT_SECRET = 'test-fd-league-pilot-secret'
const ADMIN_EMAIL = 'admin@palpitae.com'
const PILOT_EMAIL = 'piloto@palpitae.com'
const ORDINARY_EMAIL = 'comum@palpitae.com'
const USER_ADMIN = 'u-admin'
const USER_PILOT = 'u-pilot'
const USER_ORDINARY = 'u-ordinary'

const handles: DatabaseSync[] = []

afterEach(() => {
  for (const sqlite of handles.splice(0)) sqlite.close()
  vi.unstubAllGlobals()
})

function makeEnv(db: D1Database, overrides: Partial<Env> = {}): Env {
  return {
    DB: db,
    JWT_SECRET,
    ADMIN_EMAIL,
    PILOT_EMAILS: PILOT_EMAIL,
    GOOGLE_CLIENT_ID: 'cid',
    GOOGLE_CLIENT_SECRET: 'csec',
    BASE_URL: 'https://api.palpitae.com',
    FRONTEND_URL: 'https://palpitae.com',
    FOOTBALL_API_KEY: 'test-football-key',
    RESEND_API_KEY: 'test-resend-key',
    ...overrides,
  }
}

const fakeExecutionCtx = {
  waitUntil: vi.fn(),
  passThroughOnException: vi.fn(),
  props: {},
} as unknown as ExecutionContext

type Team = { id: number; name: string; shortName: string; tla: string; crest: string }

function team(id: number, name: string, tla: string): Team {
  return { id, name, shortName: name, tla, crest: `https://crests.example/${id}.png` }
}

type LeaguePilot = {
  title: string
  competitionId: string
  name: string
  slug: string
  externalId: string
  apiName: string
  code: string
  syncCodes: string[]
  groupName: string
  aliasSlugs?: string[]
  teams: [Team, Team, Team, Team]
  matchIds: [number, number, number]
  espnFallback?: { codes: string[]; slug: string }
}

const LEAGUES: LeaguePilot[] = [
  {
    title: 'Serie A',
    competitionId: '20190000-0000-4000-8000-000000002026',
    name: 'Serie A Italiana',
    slug: 'serie-a-2026',
    externalId: '2019',
    apiName: 'Serie A',
    code: 'SA',
    syncCodes: ['SA', 'SA', '2019'],
    groupName: 'Bolão da Serie A Italiana',
    teams: [
      team(108, 'FC Internazionale Milano', 'INT'),
      team(98, 'AC Milan', 'MIL'),
      team(109, 'Juventus FC', 'JUV'),
      team(113, 'SSC Napoli', 'NAP'),
    ],
    matchIds: [574701, 574702, 574703],
  },
  {
    title: 'La Liga',
    competitionId: '20140000-0000-4000-8000-000000002026',
    name: 'La Liga',
    slug: 'la-liga-2026',
    externalId: '2014',
    apiName: 'Primera Division',
    code: 'PD',
    syncCodes: ['PD', 'PD', '2014'],
    groupName: 'Bolão da La Liga',
    aliasSlugs: ['%primera%'],
    teams: [
      team(86, 'Real Madrid CF', 'RMA'),
      team(81, 'FC Barcelona', 'FCB'),
      team(78, 'Club Atlético de Madrid', 'ATM'),
      team(559, 'Sevilla FC', 'SEV'),
    ],
    matchIds: [564701, 564702, 564703],
  },
  {
    title: 'Bundesliga',
    competitionId: '20020000-0000-4000-8000-000000002026',
    name: 'Bundesliga',
    slug: 'bundesliga-2026',
    externalId: '2002',
    apiName: 'Bundesliga',
    code: 'BL1',
    syncCodes: ['BL1', 'BL1', '2002'],
    groupName: 'Bolão da Bundesliga',
    teams: [
      team(5, 'FC Bayern München', 'FCB'),
      team(4, 'Borussia Dortmund', 'BVB'),
      team(3, 'Bayer 04 Leverkusen', 'B04'),
      team(721, 'RB Leipzig', 'RBL'),
    ],
    matchIds: [554701, 554702, 554703],
  },
  {
    title: 'Primeira Liga',
    competitionId: '20170000-0000-4000-8000-000000002026',
    name: 'Primeira Liga',
    slug: 'primeira-liga-2026',
    externalId: '2017',
    apiName: 'Primeira Liga',
    code: 'PPL',
    syncCodes: ['PPL', 'PPL', '2017'],
    groupName: 'Bolão da Primeira Liga',
    teams: [
      team(1903, 'Sport Lisboa e Benfica', 'BEN'),
      team(503, 'FC Porto', 'FCP'),
      team(498, 'Sporting Clube de Portugal', 'SPO'),
      team(5613, 'Sporting Clube de Braga', 'SCB'),
    ],
    matchIds: [554801, 554802, 554803],
  },
  {
    title: 'Championship',
    competitionId: '20160000-0000-4000-8000-000000002026',
    name: 'Championship',
    slug: 'championship-2026',
    externalId: '2016',
    apiName: 'Championship',
    code: 'ELC',
    syncCodes: ['ELC', 'ELC', '2016'],
    groupName: 'Bolão do Championship',
    teams: [
      team(341, 'Leeds United FC', 'LEE'),
      team(71, 'Sunderland AFC', 'SUN'),
      team(68, 'Norwich City FC', 'NOR'),
      team(343, 'Middlesbrough FC', 'MID'),
    ],
    matchIds: [341101, 341102, 341103],
    espnFallback: { codes: ['ELC', '2016'], slug: 'eng.2' },
  },
  {
    title: 'Eredivisie',
    competitionId: '20030000-0000-4000-8000-000000002026',
    name: 'Eredivisie',
    slug: 'eredivisie-2026',
    externalId: '2003',
    apiName: 'Eredivisie',
    code: 'DED',
    syncCodes: ['DED', 'DED', '2003'],
    groupName: 'Bolão da Eredivisie',
    teams: [
      team(678, 'AFC Ajax', 'AJA'),
      team(674, 'PSV', 'PSV'),
      team(675, 'Feyenoord Rotterdam', 'FEY'),
      team(682, 'AZ Alkmaar', 'AZ'),
    ],
    matchIds: [200101, 200102, 200103],
    espnFallback: { codes: ['DED', '2003'], slug: 'ned.1' },
  },
  {
    title: 'Ligue 1',
    competitionId: '20150000-0000-4000-8000-000000002026',
    name: 'Ligue 1',
    slug: 'ligue-1-2026',
    externalId: '2015',
    apiName: 'Ligue 1',
    code: 'FL1',
    syncCodes: ['FL1', 'FL1', '2015'],
    groupName: 'Bolão da Ligue 1',
    teams: [
      team(524, 'Paris Saint-Germain FC', 'PSG'),
      team(516, 'Olympique de Marseille', 'OM'),
      team(523, 'Olympique Lyonnais', 'OL'),
      team(548, 'AS Monaco FC', 'ASM'),
    ],
    matchIds: [548101, 548102, 548103],
    espnFallback: { codes: ['FL1', '2015'], slug: 'fra.1' },
  },
]

function buildMatches(league: LeaguePilot, finished: boolean) {
  const [home1, away1, home2, away2] = league.teams
  const [id1, id2, id3] = league.matchIds
  const futureDate = '2099-08-16T15:00:00Z'
  return [
    {
      id: id1,
      utcDate: futureDate,
      status: finished ? 'FINISHED' : 'TIMED',
      matchday: 1,
      stage: 'REGULAR_SEASON',
      group: null,
      homeTeam: home1,
      awayTeam: away1,
      score: {
        winner: finished ? ('HOME_TEAM' as const) : null,
        duration: 'REGULAR' as const,
        fullTime: { home: finished ? 2 : null, away: finished ? 1 : null },
        halfTime: { home: null, away: null },
      },
    },
    {
      id: id2,
      utcDate: '2099-08-17T17:00:00Z',
      status: finished ? 'FINISHED' : 'TIMED',
      matchday: 1,
      stage: 'REGULAR_SEASON',
      group: null,
      homeTeam: home2,
      awayTeam: away2,
      score: {
        winner: finished ? ('DRAW' as const) : null,
        duration: 'REGULAR' as const,
        fullTime: { home: finished ? 1 : null, away: finished ? 1 : null },
        halfTime: { home: null, away: null },
      },
    },
    {
      id: id3,
      utcDate: '2099-08-23T19:00:00Z',
      status: finished ? 'FINISHED' : 'TIMED',
      matchday: 2,
      stage: 'REGULAR_SEASON',
      group: null,
      homeTeam: away1,
      awayTeam: home2,
      score: {
        winner: finished ? ('AWAY_TEAM' as const) : null,
        duration: 'REGULAR' as const,
        fullTime: { home: finished ? 0 : null, away: finished ? 2 : null },
        halfTime: { home: null, away: null },
      },
    },
  ]
}

function stubFootballDataApi(league: LeaguePilot, finished: boolean) {
  const numeric = Number(league.externalId)
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string | URL | Request) => {
      const url = String(input)
      if (
        url.includes(`/competitions/${league.code}/matches`) ||
        url.includes(`/competitions/${league.externalId}/matches`)
      ) {
        return new Response(
          JSON.stringify({
            competition: {
              id: numeric,
              name: league.apiName,
              code: league.code,
              type: 'LEAGUE',
            },
            matches: buildMatches(league, finished),
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      return new Response('Not found', { status: 404 })
    }),
  )
}

describe.each(LEAGUES)('$title em piloto pelo football-data', (league) => {
  it('cadastra a liga piloto, sincroniza sem duplicar e permite grupo e palpite ao admin', async () => {
    const { sqlite, db } = createSqliteD1()
    handles.push(sqlite)
    const env = makeEnv(db)

    sqlite.exec(`
      INSERT INTO users (id, email, provider, provider_id, user_name) VALUES
        ('${USER_ADMIN}', '${ADMIN_EMAIL}', 'google', 'g-admin', 'Admin'),
        ('${USER_PILOT}', '${PILOT_EMAIL}', 'google', 'g-pilot', 'Piloto'),
        ('${USER_ORDINARY}', '${ORDINARY_EMAIL}', 'google', 'g-ordinary', 'Comum');
      INSERT INTO profiles (user_id, nickname) VALUES
        ('${USER_ADMIN}', 'Admin'),
        ('${USER_PILOT}', 'Piloto'),
        ('${USER_ORDINARY}', 'Comum');
    `)

    const tokens = {
      admin: await signJwt({ sub: USER_ADMIN, email: ADMIN_EMAIL }, JWT_SECRET, 3600),
      pilot: await signJwt({ sub: USER_PILOT, email: PILOT_EMAIL }, JWT_SECRET, 3600),
      ordinary: await signJwt({ sub: USER_ORDINARY, email: ORDINARY_EMAIL }, JWT_SECRET, 3600),
    }

    const request = (path: string, user: keyof typeof tokens, init: RequestInit = {}) =>
      worker.fetch(
        new Request(`https://api.palpitae.com${path}`, {
          ...init,
          headers: {
            Cookie: `session=${tokens[user]}`,
            'Content-Type': 'application/json',
            ...(init.headers as Record<string, string> | undefined),
          },
        }),
        env,
        fakeExecutionCtx,
      )

    const seededRow = sqlite
      .prepare(
        `SELECT id, name, slug, external_id, provider, season, status, type, penalty_phases, visibility
           FROM competitions WHERE id = ?`,
      )
      .get(league.competitionId)
    expect(seededRow).toEqual({
      id: league.competitionId,
      name: league.name,
      slug: league.slug,
      external_id: league.externalId,
      provider: 'football-data',
      season: '2026',
      status: 'ongoing',
      type: 'league',
      penalty_phases: '[]',
      visibility: 'pilot',
    })

    const ordinaryCompsRes = await request('/competitions', 'ordinary')
    expect(ordinaryCompsRes.status).toBe(200)
    const ordinaryComps = (await ordinaryCompsRes.json()) as {
      competitions: Array<{ id: string }>
    }
    expect(ordinaryComps.competitions.map((c) => c.id)).not.toContain(league.competitionId)

    for (const user of ['admin', 'pilot'] as const) {
      const res = await request('/competitions', user)
      expect(res.status).toBe(200)
      const body = (await res.json()) as {
        competitions: Array<{ id: string; slug: string; has_penalty_phases: boolean }>
      }
      expect(body.competitions).toContainEqual(
        expect.objectContaining({
          id: league.competitionId,
          slug: league.slug,
          has_penalty_phases: false,
        }),
      )
    }

    stubFootballDataApi(league, false)
    for (const code of league.syncCodes) {
      const syncRes = await request('/matches/sync', 'admin', {
        method: 'POST',
        body: JSON.stringify({ competition: code, season: 2026 }),
      })
      expect(syncRes.status).toBe(200)
      const syncBody = (await syncRes.json()) as {
        ok: boolean
        synced: { competition: string; matches: number }
      }
      expect(syncBody).toMatchObject({
        ok: true,
        synced: { competition: league.name, matches: 3 },
      })
    }

    const afterSync = sqlite
      .prepare(
        `SELECT id, name, slug, external_id, type, penalty_phases, visibility, provider, status
           FROM competitions WHERE slug = ?`,
      )
      .get(league.slug)
    expect(afterSync).toEqual({
      id: league.competitionId,
      name: league.name,
      slug: league.slug,
      external_id: league.externalId,
      type: 'league',
      penalty_phases: '[]',
      visibility: 'pilot',
      provider: 'football-data',
      status: 'ongoing',
    })

    const aliasClause = (league.aliasSlugs ?? [])
      .map((pattern) => ` OR slug LIKE '${pattern}'`)
      .join('')
    const duplicateSlugCount = sqlite
      .prepare(
        `SELECT COUNT(*) AS total FROM competitions
         WHERE external_id = ? OR slug = ?${aliasClause}`,
      )
      .get(league.externalId, league.slug) as { total: number }
    expect(duplicateSlugCount.total).toBe(1)

    expect(sqlite.prepare(`SELECT COUNT(*) AS total FROM matches`).get()).toEqual({ total: 3 })
    expect(sqlite.prepare(`SELECT COUNT(*) AS total FROM teams`).get()).toEqual({ total: 4 })

    const createGroupRes = await request('/groups', 'admin', {
      method: 'POST',
      body: JSON.stringify({
        name: league.groupName,
        competition_id: league.competitionId,
        points_exact: 3,
        points_winner: 1,
        points_penalty: 0,
      }),
    })
    expect(createGroupRes.status).toBe(201)
    const { group } = (await createGroupRes.json()) as { group: { id: string } }

    const detailRes = await request(`/groups/${group.id}`, 'admin')
    expect(detailRes.status).toBe(200)
    const detail = (await detailRes.json()) as {
      group: { competition_name: string; competition_type: string }
    }
    expect(detail.group).toMatchObject({
      competition_name: league.name,
      competition_type: 'league',
    })

    const matchesRes = await request(`/matches?competition_id=${league.competitionId}`, 'admin')
    expect(matchesRes.status).toBe(200)
    const { matches } = (await matchesRes.json()) as {
      matches: Array<{ id: string; phase: string; round: string; round_label: string }>
    }
    expect(matches).toHaveLength(3)
    expect(matches[0]).toMatchObject({
      phase: 'REGULAR_SEASON',
      round: '1',
      round_label: 'Rodada 1',
    })

    const openMatch = matches[0]
    const predRes = await request('/predictions', 'admin', {
      method: 'PUT',
      body: JSON.stringify({
        group_id: group.id,
        match_id: openMatch.id,
        predicted_home_score: 2,
        predicted_away_score: 1,
      }),
    })
    expect(predRes.status).toBe(200)

    const predsRes = await request(`/predictions?group_id=${group.id}`, 'admin')
    expect(predsRes.status).toBe(200)
    const { predictions } = (await predsRes.json()) as {
      predictions: Array<{
        match_id: string
        predicted_home_score: number
        predicted_away_score: number
      }>
    }
    expect(predictions).toContainEqual(
      expect.objectContaining({
        match_id: openMatch.id,
        predicted_home_score: 2,
        predicted_away_score: 1,
      }),
    )
  })

  if (league.espnFallback) {
    const { codes, slug } = league.espnFallback
    it(`mantém o mapeamento ${codes.join('/')} para ${slug} no fallback da ESPN`, () => {
      for (const code of codes) {
        expect(FOOTBALL_DATA_TO_ESPN[code]).toBe(slug)
      }
    })
  }
})
