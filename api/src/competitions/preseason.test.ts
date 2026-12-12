import { Hono } from 'hono'
import { afterEach, expect, it, vi } from 'vitest'
import { signJwt } from '../auth/jwt'
import { groupsRouter } from '../groups/router'
import { discoverFixtures } from '../matches/fixtureDiscovery'
import { matchesRouter } from '../matches/router'
import { syncFixtures } from '../matches/sync'
import { PENDING_MATCHES_SQL } from '../notifications/roundReminder'
import { sendScheduleReleaseEmails } from '../notifications/scheduleRelease'
import { predictionsRouter } from '../predictions/router'
import { publicRouter } from '../public/router'
import { createSqliteD1 } from '../testing/sqliteD1'
import type { AppContext } from '../types'
import { competitionsRouter } from './router'

const adminEmail = 'admin@example.test'
const jwtSecret = 'local-preseason-secret'

function fixture(id: number, round: number, year: number, hasTeams = true) {
  return {
    id,
    season: { startDate: `${year}-01-01` },
    utcDate: `${year}-12-20T19:00:00Z`,
    status: 'TIMED',
    matchday: round,
    stage: 'REGULAR_SEASON',
    homeTeam: { id: hasTeams ? 1 : null, name: 'Clube da Serra', shortName: 'Serra', tla: 'SER' },
    awayTeam: { id: 2, name: 'Clube do Vale', shortName: 'Vale', tla: 'VAL' },
    score: { winner: null, duration: 'REGULAR', fullTime: { home: null, away: null } },
  }
}

afterEach(() => vi.unstubAllGlobals())

it('cadastra a temporada, aceita o convite e abre os palpites só quando chega a primeira rodada', async () => {
  const { db, sqlite } = createSqliteD1()
  try {
    sqlite.exec(`UPDATE competitions SET status = 'finished';
      INSERT INTO users (id, email, provider, provider_id, email_unsubscribed_at) VALUES
      ('admin', '${adminEmail}', 'google', 'admin', NULL),
      ('friend', 'amigo@example.test', 'google', 'friend', NULL),
      ('opt-out', 'opt-out@example.test', 'google', 'opt-out', datetime('now')),
      ('late', 'late@example.test', 'google', 'late', NULL)`)

    const env = {
      DB: db,
      JWT_SECRET: jwtSecret,
      ADMIN_EMAIL: adminEmail,
      BASE_URL: 'http://localhost:8787',
      FRONTEND_URL: 'http://localhost:5173',
      RESEND_API_KEY: 'local-stub',
    } as AppContext['Bindings']
    const app = new Hono<AppContext>()
      .route('/matches', matchesRouter)
      .route('/competitions', competitionsRouter)
      .route('/groups', groupsRouter)
      .route('/predictions', predictionsRouter)
      .route('/public', publicRouter)

    async function request(path: string, user = 'admin', body?: object, method = 'POST') {
      const email = user === 'admin' ? adminEmail : 'amigo@example.test'
      const token = await signJwt({ sub: user, email }, jwtSecret, 3600)
      return app.request(
        path,
        {
          headers: { Cookie: `session=${token}`, 'Content-Type': 'application/json' },
          ...(body && { method, body: JSON.stringify(body) }),
        },
        env,
      )
    }

    const year = Math.max(new Date().getUTCFullYear() + 1, 2027)
    const expectedOn = `${year}-01-10`
    const register = {
      competition: 'BSA',
      season: year,
      preseason: { schedule_expected_on: expectedOn },
    }
    expect((await request('/matches/sync', 'friend', register)).status).toBe(403)
    expect(
      (
        await request('/matches/sync', 'admin', {
          ...register,
          preseason: { schedule_expected_on: `${year}-02-30` },
        })
      ).status,
    ).toBe(400)
    const created = await request('/matches/sync', 'admin', register)
    expect(created.status).toBe(200)
    const { competition } = await created.json<{ competition: { id: string } }>()
    expect(competition).toMatchObject({
      slug: `campeonato-brasileiro-serie-a-${year}`,
      status: 'upcoming',
      visibility: 'public',
    })
    expect(
      await (await request('/matches/sync', 'admin', { ...register, preseason: {} })).json(),
    ).toMatchObject({ competition: { id: competition.id, schedule_expected_on: expectedOn } })
    expect(await (await request('/competitions', 'friend')).json()).toMatchObject({
      competitions: expect.arrayContaining([
        expect.objectContaining({ id: competition.id, preseason: true }),
      ]),
    })

    const groupRequest = { name: 'Grupo da Serra', competition_id: competition.id }
    const createGroup = await request('/groups', 'admin', groupRequest)
    expect(createGroup.status).toBe(201)
    const { group } = await createGroup.json<{
      group: { id: string; invite_code: string; name: string }
    }>()
    const inviteUrl = `/public/invites/${group.invite_code}`
    expect(await (await app.request(inviteUrl, {}, env)).json()).toMatchObject({
      invite: { group_name: group.name, preseason: { schedule_expected_on: expectedOn } },
    })
    const join = { invite_code: group.invite_code }
    expect((await request('/groups/join', 'friend', join)).status).toBe(200)
    expect((await request('/groups/join', 'opt-out', join)).status).toBe(200)
    expect(
      (await request('/groups', 'admin', { ...groupRequest, name: 'Outro grupo da Serra' })).status,
    ).toBe(201)
    const groupUrl = `/groups/${group.id}`
    expect(await (await request(groupUrl, 'friend')).json()).toMatchObject({
      group: {
        member_count: 3,
        user_position: null,
        ranking_pending: true,
        preseason: { schedule_expected_on: expectedOn },
      },
    })
    expect(await (await request(`${groupUrl}/members`, 'friend')).json()).toMatchObject({
      members: expect.arrayContaining([expect.objectContaining({ user_id: 'friend' })]),
    })
    const matchesUrl = `/matches?competition_id=${competition.id}`
    expect(await (await request(matchesUrl)).json()).toEqual({ matches: [], default_round: null })

    let feed: ReturnType<typeof fixture>[] = []
    const deliveryKeys = new Set<string>()
    const attempted: string[] = []
    let simulateTimeout = true
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit) => {
        if (new URL(url).hostname === 'api.resend.com') {
          const idempotencyKey = new Headers(init.headers).get('Idempotency-Key')!
          const email = JSON.parse(String(init.body))
          attempted.push(email.to)
          deliveryKeys.add(idempotencyKey)
          expect(email.subject).toBe(`Saiu a tabela do Brasileirão Série A ${year}`)
          expect(email.headers['List-Unsubscribe']).toContain('/notifications/unsubscribe?token=')
          if (email.to === adminEmail && simulateTimeout) {
            simulateTimeout = false
            throw new Error('conexão caiu após o aceite')
          }
          return Response.json({})
        }
        expect(new URL(url).pathname).toBe('/v4/competitions/2013/matches')
        expect(new URL(url).searchParams.get('season')).toBe(String(year))
        return Response.json({ competition: { id: 2013, code: 'BSA' }, matches: feed })
      }),
    )

    await discoverFixtures(db, 'provider-stub')
    await sendScheduleReleaseEmails(env)
    expect(attempted).toEqual([])

    feed = [fixture(1, 1, year - 1)]
    await discoverFixtures(db, 'provider-stub')
    expect(sqlite.prepare('SELECT count(*) AS n FROM matches').get()?.n).toBe(0)

    feed = [fixture(2, 1, year, false), fixture(3, 2, year)]
    await discoverFixtures(db, 'provider-stub')
    expect(await (await request(matchesUrl)).json()).toEqual({ matches: [], default_round: null })
    await sendScheduleReleaseEmails(env)
    expect(attempted).toEqual([])

    const dashboard = await (
      await request('/groups')
    ).json<{ groups: { pending_predictions: number; next_deadline: unknown }[] }>()
    expect(dashboard.groups[0]).toMatchObject({ pending_predictions: 0, next_deadline: null })
    expect(
      sqlite.prepare(PENDING_MATCHES_SQL).all(`${year}-12-19`, `${year}-12-21`, `${year}-12-19`),
    ).toEqual([])

    feed = [fixture(2, 1, year), fixture(3, 2, year)]
    await discoverFixtures(db, 'provider-stub')
    const matches = await (
      await request(matchesUrl)
    ).json<{ default_round: string; matches: { id: string; round: string }[] }>()
    expect(matches.default_round).toBe('1')
    const match = matches.matches.find((row) => row.round === '1')
    if (!match) throw new Error('Faltou o jogo da primeira rodada')
    const opened = await (
      await request(groupUrl, 'friend')
    ).json<{ group: { ranking_pending: boolean } }>()
    expect(opened.group).not.toHaveProperty('preseason')
    expect(opened.group.ranking_pending).toBe(true)
    expect((await request('/matches/sync', 'admin', register)).status).toBe(409)
    expect(
      (
        await request(
          '/predictions',
          'friend',
          {
            group_id: group.id,
            match_id: match.id,
            predicted_home_score: 2,
            predicted_away_score: 0,
          },
          'PUT',
        )
      ).status,
    ).toBe(200)

    expect((await request('/groups/join', 'late', join)).status).toBe(200)
    sqlite.exec(
      `UPDATE group_members SET joined_at = datetime('now', '+1 second') WHERE user_id = 'late'`,
    )
    const now = Date.now()
    await Promise.all([sendScheduleReleaseEmails(env, now), sendScheduleReleaseEmails(env, now)])
    await sendScheduleReleaseEmails(env, now + 60 * 60_000)
    await sendScheduleReleaseEmails(env, now + 25 * 60 * 60_000)
    expect(attempted.sort()).toEqual([adminEmail, adminEmail, 'amigo@example.test'].sort())
    expect(deliveryKeys.size).toBe(2)
    expect(
      sqlite
        .prepare('SELECT count(*) AS n FROM email_schedule_release_sends WHERE sent_at IS NOT NULL')
        .get()?.n,
    ).toBe(2)
  } finally {
    sqlite.close()
  }
})

it('aceita jogo remarcado para janeiro quando a temporada do provedor é a pedida', async () => {
  const { db, sqlite } = createSqliteD1()
  try {
    const year = 2027
    const remarcado = { ...fixture(9, 1, year), utcDate: `${year + 1}-01-05T22:00:00Z` }
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({ competition: { id: 2013, code: 'BSA', name: 'Série A' }, matches: [remarcado] }),
      ),
    )

    await syncFixtures({ competitionCode: 'BSA', season: year, apiKey: 'provider-stub', db })

    expect(sqlite.prepare('SELECT count(*) AS n FROM matches').get()?.n).toBe(1)
  } finally {
    sqlite.close()
  }
})
