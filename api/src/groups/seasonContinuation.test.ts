/// <reference types="node" />
import type { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, it, vi } from 'vitest'
import worker from '../index'
import { signJwt } from '../auth/jwt'
import { createSqliteD1 } from '../testing/sqliteD1'
import { sendSeasonContinuationEmails } from '../notifications/seasonContinuationEmail'
import { sendScheduleReleaseEmails } from '../notifications/scheduleRelease'
import type { Env } from '../types'

const JWT_SECRET = 'test-season-continuation'

const handles: DatabaseSync[] = []
const pending: Promise<unknown>[] = []
afterEach(async () => {
  await Promise.all(pending.splice(0))
  for (const sqlite of handles.splice(0)) sqlite.close()
  vi.unstubAllGlobals()
})

async function token(userId: string, email = `${userId}@example.com`) {
  return signJwt({ sub: userId, email, jti: crypto.randomUUID() }, JWT_SECRET, 3600)
}

async function fixture(opts?: {
  withNext?: boolean
  withMember?: boolean
  pilotNext?: boolean
  pilotOwner?: boolean
}) {
  const { sqlite, db } = createSqliteD1()
  handles.push(sqlite)
  const withNext = opts?.withNext !== false
  const withMember = opts?.withMember !== false

  sqlite.exec(`
    INSERT INTO users (id, email, provider, provider_id) VALUES
      ('owner', 'owner@example.com', 'google', '1'),
      ('member', 'member@example.com', 'google', '2'),
      ('member2', 'member2@example.com', 'google', '3'),
      ('stranger', 'stranger@example.com', 'google', '9');
    INSERT INTO competitions
      (id, name, slug, external_id, provider, season, status, type, penalty_phases, visibility)
    VALUES
      ('comp-2026', 'Brasileirão Série A', 'campeonato-brasileiro-serie-a-2026',
       '2013', 'football-data', '2026', 'finished', 'league', '[]', 'public')
      ${
        withNext
          ? `,( 'comp-2027', 'Brasileirão Série A', 'campeonato-brasileiro-serie-a-2027',
       '2013', 'football-data', '2027', 'upcoming', 'league', '[]', '${
         opts?.pilotNext ? 'pilot' : 'public'
       }')`
          : ''
      };
    INSERT INTO groups
      (id, name, competition_id, owner_user_id, invite_code, public_id,
       points_exact, points_winner, points_penalty, points_classified, predictions_visibility)
    VALUES
      ('group-2026', 'Bolão da Firma', 'comp-2026', 'owner', 'ABCD-2026',
       'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 5, 2, 1, 0, 'hidden');
    UPDATE groups SET double_match_enabled = 0 WHERE id = 'group-2026';
    INSERT INTO group_members (id, group_id, user_id, role) VALUES
      ('gm-owner', 'group-2026', 'owner', 'owner')
      ${withMember ? `,('gm-member', 'group-2026', 'member', 'member')` : ''}
      ${withMember ? `,('gm-member2', 'group-2026', 'member2', 'member')` : ''};
  `)

  const writeDataPoint = vi.fn()
  const waitUntil = vi.fn((p: Promise<unknown>) => {
    pending.push(p)
    return p
  })
  const fetchMock = vi.fn(async () => new Response('{"id":"email-1"}', { status: 200 }))
  vi.stubGlobal('fetch', fetchMock)

  const env = {
    DB: db,
    JWT_SECRET,
    BASE_URL: 'https://api.palpitae.com.br',
    FRONTEND_URL: 'https://palpitae.com.br',
    FOOTBALL_API_KEY: 'test-key',
    RESEND_API_KEY: 're_test',
    AE: { writeDataPoint },
    ...(opts?.pilotOwner ? { PILOT_EMAILS: 'owner@example.com' } : {}),
  } as unknown as Env
  const ctx = {
    waitUntil,
    passThroughOnException: vi.fn(),
  } as unknown as ExecutionContext

  async function request(path: string, user: string, method = 'GET') {
    const session = await token(user)
    return worker.fetch(
      new Request(`https://api.palpitae.com.br${path}`, {
        method,
        headers: {
          Cookie: `session=${session}`,
          'CF-Connecting-IP': '192.0.2.1',
        },
      }),
      env,
      ctx,
    )
  }

  return { sqlite, db, request, fetchMock, waitUntil, writeDataPoint }
}

function fillWithGroups(sqlite: DatabaseSync, count: number, groupOwner: string) {
  const pad = (i: number) => String(i).padStart(2, '0')
  sqlite.exec(`
    INSERT INTO groups (id, name, competition_id, owner_user_id, invite_code) VALUES
      ${Array.from({ length: count }, (_, i) => `('xg-${pad(i)}', 'Grupo extra ${pad(i)}', 'comp-2026', '${groupOwner}', 'XG0-${pad(i)}')`).join(',')};
    INSERT INTO group_members (id, group_id, user_id) VALUES
      ${Array.from({ length: count }, (_, i) => `('xgm-${pad(i)}', 'xg-${pad(i)}', 'owner')`).join(',')};
  `)
}

describe('continuar grupo na próxima temporada', () => {
  it('cria o grupo sucessor com o mesmo nome e regras, e convida os membros', async () => {
    const { request, sqlite, waitUntil } = await fixture()

    const res = await request('/groups/group-2026/continue-season', 'owner', 'POST')
    expect(res.status).toBe(201)
    const body = (await res.json()) as {
      created: boolean
      invites_created: number
      group: {
        id: string
        name: string
        competition_id: string
        points_exact?: number
        invite_code?: string
      }
    }
    expect(body.created).toBe(true)
    expect(body.invites_created).toBe(2)
    expect(body.group.name).toBe('Bolão da Firma')
    expect(body.group.competition_id).toBe('comp-2027')
    expect(body.group.invite_code).toMatch(/^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/)

    const successor = sqlite
      .prepare(
        `SELECT name, competition_id, points_exact, points_winner, points_penalty,
                points_classified, predictions_visibility, double_match_enabled,
                predecessor_group_id, owner_user_id
         FROM groups WHERE id = ?`,
      )
      .get(body.group.id) as Record<string, unknown>
    expect(successor).toMatchObject({
      name: 'Bolão da Firma',
      competition_id: 'comp-2027',
      points_exact: 5,
      points_winner: 2,
      points_penalty: 1,
      points_classified: 0,
      predictions_visibility: 'hidden',
      double_match_enabled: 0,
      predecessor_group_id: 'group-2026',
      owner_user_id: 'owner',
    })

    const ownerMember = sqlite
      .prepare(`SELECT role FROM group_members WHERE group_id = ? AND user_id = 'owner'`)
      .get(body.group.id) as { role: string }
    expect(ownerMember.role).toBe('owner')

    const memberInNew = sqlite
      .prepare(`SELECT id FROM group_members WHERE group_id = ? AND user_id = 'member'`)
      .get(body.group.id)
    expect(memberInNew).toBeUndefined()

    const invites = sqlite
      .prepare(
        `SELECT user_id, status FROM group_season_invites
         WHERE target_group_id = ? ORDER BY user_id`,
      )
      .all(body.group.id) as { user_id: string; status: string }[]
    expect(invites).toEqual([
      { user_id: 'member', status: 'pending' },
      { user_id: 'member2', status: 'pending' },
    ])

    expect(waitUntil).toHaveBeenCalled()
    await Promise.all(waitUntil.mock.calls.map(([p]) => p))
  })

  it('repetir a ação não cria grupo duplicado', async () => {
    const { request, sqlite } = await fixture()

    const first = await request('/groups/group-2026/continue-season', 'owner', 'POST')
    expect(first.status).toBe(201)
    const firstBody = (await first.json()) as { group: { id: string }; created: boolean }

    const second = await request('/groups/group-2026/continue-season', 'owner', 'POST')
    expect(second.status).toBe(200)
    const secondBody = (await second.json()) as {
      group: { id: string; invite_code: string; public_id: string }
      created: boolean
      invites_created: number
    }
    expect(secondBody.created).toBe(false)
    expect(secondBody.group.id).toBe(firstBody.group.id)
    expect(secondBody.invites_created).toBe(0)
    expect(secondBody.group.invite_code).toMatch(/^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/)
    const stored = sqlite
      .prepare('SELECT invite_code, public_id FROM groups WHERE id = ?')
      .get(firstBody.group.id) as { invite_code: string; public_id: string }
    expect(secondBody.group.invite_code).toBe(stored.invite_code)
    expect(secondBody.group.public_id).toBe(stored.public_id)
  })

  it('só o dono continua e só quando existe a temporada seguinte', async () => {
    const withNext = await fixture()
    const memberRes = await withNext.request(
      '/groups/group-2026/continue-season',
      'member',
      'POST',
    )
    expect(memberRes.status).toBe(403)
    expect(await memberRes.json()).toEqual({
      error: 'Só o dono do grupo pode continuar na próxima temporada',
    })

    const withoutNext = await fixture({ withNext: false })
    const missing = await withoutNext.request(
      '/groups/group-2026/continue-season',
      'owner',
      'POST',
    )
    expect(missing.status).toBe(404)
    expect(await missing.json()).toEqual({
      error: 'A próxima temporada desta competição ainda não está disponível',
    })
  })

  it('grupo desconhecido ou apagado responde 404', async () => {
    const { request, sqlite } = await fixture()
    sqlite.exec(`UPDATE groups SET deleted_at = datetime('now') WHERE id = 'group-2026'`)

    const missing = await request('/groups/grupo-inexistente/continue-season', 'owner', 'POST')
    expect(missing.status).toBe(404)
    expect(await missing.json()).toEqual({ error: 'Grupo não encontrado' })

    const deleted = await request('/groups/group-2026/continue-season', 'owner', 'POST')
    expect(deleted.status).toBe(404)
    expect(await deleted.json()).toEqual({ error: 'Grupo não encontrado' })
  })

  it('temporada seguinte piloto só aparece para quem tem acesso de piloto', async () => {
    const blind = await fixture({ pilotNext: true })
    const blindRes = await blind.request('/groups/group-2026/continue-season', 'owner', 'POST')
    expect(blindRes.status).toBe(404)
    expect(await blindRes.json()).toEqual({
      error: 'A próxima temporada desta competição ainda não está disponível',
    })

    const pilot = await fixture({ pilotNext: true, pilotOwner: true })
    const res = await pilot.request('/groups/group-2026/continue-season', 'owner', 'POST')
    expect(res.status).toBe(201)
    const body = (await res.json()) as { group: { competition_id: string }; created: boolean }
    expect(body.created).toBe(true)
    expect(body.group.competition_id).toBe('comp-2027')
  })

  it('dono no teto de grupos criados recebe 409 e não cria sucessor', async () => {
    const { request, sqlite } = await fixture()
    fillWithGroups(sqlite, 19, 'owner')

    const res = await request('/groups/group-2026/continue-season', 'owner', 'POST')
    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({
      error: 'Você já tem 20 grupos criados. Exclua um para criar outro.',
    })
    const successors = sqlite
      .prepare(`SELECT COUNT(*) AS n FROM groups WHERE predecessor_group_id = 'group-2026'`)
      .get() as { n: number }
    expect(successors.n).toBe(0)
  })

  it('dono no teto de participações recebe 409 e não cria sucessor', async () => {
    const { request, sqlite } = await fixture()
    fillWithGroups(sqlite, 49, 'stranger')

    const res = await request('/groups/group-2026/continue-season', 'owner', 'POST')
    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({
      error: 'Você já participa de 50 grupos. Saia de um para criar outro.',
    })
    const successors = sqlite
      .prepare(`SELECT COUNT(*) AS n FROM groups WHERE predecessor_group_id = 'group-2026'`)
      .get() as { n: number }
    expect(successors.n).toBe(0)
  })

  it('GET do grupo traz next_season só para o dono', async () => {
    const { request } = await fixture()

    const ownerRes = await request('/groups/group-2026', 'owner')
    const ownerBody = (await ownerRes.json()) as {
      group: {
        next_season?: {
          competition_id: string
          season: string
          successor_group_id: string | null
        }
      }
    }
    expect(ownerBody.group.next_season).toEqual({
      competition_id: 'comp-2027',
      competition_name: 'Brasileirão Série A',
      season: '2027',
      successor_group_id: null,
    })

    const memberRes = await request('/groups/group-2026', 'member')
    const memberBody = (await memberRes.json()) as { group: { next_season?: unknown } }
    expect(memberBody.group.next_season).toBeUndefined()
  })

  it('convite inexistente ou já decidido dá erro claro', async () => {
    const { request } = await fixture()

    const missingAccept = await request(
      '/groups/season-invites/inexistente/accept',
      'member',
      'POST',
    )
    expect(missingAccept.status).toBe(404)
    expect(await missingAccept.json()).toEqual({ error: 'Convite não encontrado' })
    const missingIgnore = await request(
      '/groups/season-invites/inexistente/ignore',
      'member',
      'POST',
    )
    expect(missingIgnore.status).toBe(404)
    expect(await missingIgnore.json()).toEqual({ error: 'Convite não encontrado' })

    await request('/groups/group-2026/continue-season', 'owner', 'POST')
    const list = await request('/groups/season-invites', 'member')
    const { invites } = (await list.json()) as { invites: { id: string }[] }
    await request(`/groups/season-invites/${invites[0]!.id}/ignore`, 'member', 'POST')

    const reaccept = await request(
      `/groups/season-invites/${invites[0]!.id}/accept`,
      'member',
      'POST',
    )
    expect(reaccept.status).toBe(409)
    expect(await reaccept.json()).toEqual({ error: 'Este convite não está mais pendente' })
  })

  it('membro vê o convite, aceita e só então entra; ignorar não entra', async () => {
    const { request, sqlite } = await fixture()

    await request('/groups/group-2026/continue-season', 'owner', 'POST')

    const list = await request('/groups/season-invites', 'member')
    expect(list.status).toBe(200)
    const listBody = (await list.json()) as {
      invites: { id: string; group_name: string; season: string }[]
    }
    expect(listBody.invites).toHaveLength(1)
    expect(listBody.invites[0]?.group_name).toBe('Bolão da Firma')
    expect(listBody.invites[0]?.season).toBe('2027')

    const inviteId = listBody.invites[0]!.id
    const ignoreList = await request('/groups/season-invites', 'member2')
    const ignoreBody = (await ignoreList.json()) as { invites: { id: string }[] }
    const ignoreId = ignoreBody.invites[0]!.id

    const ignored = await request(`/groups/season-invites/${ignoreId}/ignore`, 'member2', 'POST')
    expect(ignored.status).toBe(200)
    const stillOut = sqlite
      .prepare(
        `SELECT gm.id FROM group_members gm
         JOIN groups g ON g.id = gm.group_id
         WHERE gm.user_id = 'member2' AND g.competition_id = 'comp-2027'`,
      )
      .get()
    expect(stillOut).toBeUndefined()

    const accepted = await request(`/groups/season-invites/${inviteId}/accept`, 'member', 'POST')
    expect(accepted.status).toBe(200)
    const acceptedBody = (await accepted.json()) as { group: { id: string; name: string } }
    expect(acceptedBody.group.name).toBe('Bolão da Firma')

    const joined = sqlite
      .prepare(
        `SELECT role FROM group_members
         WHERE group_id = ? AND user_id = 'member'`,
      )
      .get(acceptedBody.group.id) as { role: string }
    expect(joined.role).toBe('member')

    const after = await request('/groups/season-invites', 'member')
    const afterBody = (await after.json()) as { invites: unknown[] }
    expect(afterBody.invites).toHaveLength(0)
  })

  it('repetir a ação não convida de novo quem ignorou', async () => {
    const { request, sqlite } = await fixture()
    await request('/groups/group-2026/continue-season', 'owner', 'POST')
    const list = await request('/groups/season-invites', 'member2')
    const { invites } = (await list.json()) as { invites: { id: string }[] }
    await request(`/groups/season-invites/${invites[0]!.id}/ignore`, 'member2', 'POST')
    sqlite.exec(`
      INSERT INTO users (id, email, provider, provider_id)
        VALUES ('late', 'late@example.com', 'google', '4');
      INSERT INTO group_members (id, group_id, user_id) VALUES ('gm-late', 'group-2026', 'late');
    `)

    const again = await request('/groups/group-2026/continue-season', 'owner', 'POST')

    expect(((await again.json()) as { invites_created: number }).invites_created).toBe(1)
    const pendingFor = async (user: string) => {
      const response = await request('/groups/season-invites', user)
      return ((await response.json()) as { invites: unknown[] }).invites.length
    }
    expect(await pendingFor('member2')).toBe(0)
    expect(await pendingFor('member')).toBe(1)
    expect(await pendingFor('late')).toBe(1)
  })

  it('registra se quem aceitou o convite tem cadastro recente', async () => {
    const { request, sqlite, writeDataPoint } = await fixture()
    sqlite.exec(`UPDATE users SET created_at = '2020-01-01 00:00:00' WHERE id = 'member2'`)
    await request('/groups/group-2026/continue-season', 'owner', 'POST')
    for (const user of ['member', 'member2']) {
      const list = await request('/groups/season-invites', user)
      const { invites } = (await list.json()) as { invites: { id: string }[] }
      await request(`/groups/season-invites/${invites[0]!.id}/accept`, user, 'POST')
    }

    const joined = writeDataPoint.mock.calls
      .map(([point]) => point as { indexes: string[]; blobs: string[] })
      .filter((point) => point.indexes[0] === 'group_joined')
    expect(joined.map((point) => point.blobs[4])).toEqual(['1', '0'])
  })

  it('deduplica e-mail por (temporada nova, usuário) entre vários grupos de origem', async () => {
    const { request, sqlite, waitUntil, fetchMock } = await fixture()

    sqlite.exec(`
      INSERT INTO groups
        (id, name, competition_id, owner_user_id, invite_code, public_id,
         points_exact, points_winner, points_penalty, points_classified, predictions_visibility)
      VALUES
        ('group-b', 'Outro Bolão', 'comp-2026', 'owner', 'ABCD-202B',
         'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', 3, 1, 0, 0, 'public');
      INSERT INTO group_members (id, group_id, user_id, role) VALUES
        ('gm-b-owner', 'group-b', 'owner', 'owner'),
        ('gm-b-member', 'group-b', 'member', 'member');
    `)

    const first = await request('/groups/group-2026/continue-season', 'owner', 'POST')
    expect(first.status).toBe(201)
    await Promise.all(waitUntil.mock.calls.map(([p]) => p))
    const sendsAfterFirst = fetchMock.mock.calls.length

    waitUntil.mockClear()
    const second = await request('/groups/group-b/continue-season', 'owner', 'POST')
    expect(second.status).toBe(201)
    await Promise.all(waitUntil.mock.calls.map(([p]) => p))

    const emailCalls = fetchMock.mock.calls as unknown as Array<
      [unknown, { body?: string } | undefined]
    >
    const memberEmails = emailCalls.filter(([, init]) => {
      if (!init?.body) return false
      return (JSON.parse(init.body) as { to: string }).to === 'member@example.com'
    })
    expect(memberEmails.length).toBe(1)
    expect(fetchMock.mock.calls.length).toBeGreaterThanOrEqual(sendsAfterFirst)

    const pending = sqlite
      .prepare(
        `SELECT COUNT(*) AS n FROM group_season_invites
         WHERE user_id = 'member' AND status = 'pending'`,
      )
      .get() as { n: number }
    expect(pending.n).toBe(2)
  })

  it('re-claima o envio quando o e-mail falha e a lease vence', async () => {
    const { sqlite, db, request, fetchMock, waitUntil, writeDataPoint } = await fixture()
    fetchMock.mockImplementationOnce(async () => new Response('boom', { status: 500 }))
    const t0 = Date.now()

    await request('/groups/group-2026/continue-season', 'owner', 'POST')
    await Promise.all(waitUntil.mock.calls.map(([p]) => p))

    const emailEnv = {
      DB: db,
      JWT_SECRET,
      BASE_URL: 'https://api.palpitae.com.br',
      FRONTEND_URL: 'https://palpitae.com.br',
      RESEND_API_KEY: 're_test',
      AE: { writeDataPoint },
    } as unknown as Env
    await sendSeasonContinuationEmails(
      emailEnv,
      { id: 'comp-2027', name: 'Brasileirão Série A', season: '2027' },
      ['member'],
      t0 + 31 * 60 * 1000,
    )

    const emailCalls = fetchMock.mock.calls as unknown as Array<
      [unknown, { body?: string } | undefined]
    >
    const memberEmails = emailCalls.filter(([, init]) => {
      if (!init?.body) return false
      return (JSON.parse(init.body) as { to: string }).to === 'member@example.com'
    })
    expect(memberEmails.length).toBe(2)

    const sent = sqlite
      .prepare(`SELECT sent_at FROM email_season_continuation_sends WHERE user_id = 'member'`)
      .get() as { sent_at: string | null }
    expect(sent.sent_at).not.toBeNull()
  })

  it('abandona o reenvio depois da janela de 23 horas', async () => {
    const { sqlite, db, request, fetchMock, waitUntil, writeDataPoint } = await fixture()
    fetchMock.mockImplementationOnce(async () => new Response('boom', { status: 500 }))
    const t0 = Date.now()

    await request('/groups/group-2026/continue-season', 'owner', 'POST')
    await Promise.all(waitUntil.mock.calls.map(([p]) => p))

    const emailEnv = {
      DB: db,
      JWT_SECRET,
      BASE_URL: 'https://api.palpitae.com.br',
      FRONTEND_URL: 'https://palpitae.com.br',
      RESEND_API_KEY: 're_test',
      AE: { writeDataPoint },
    } as unknown as Env
    await sendSeasonContinuationEmails(
      emailEnv,
      { id: 'comp-2027', name: 'Brasileirão Série A', season: '2027' },
      ['member'],
      t0 + 25 * 60 * 60 * 1000,
    )

    const emailCalls = fetchMock.mock.calls as unknown as Array<
      [unknown, { body?: string } | undefined]
    >
    const memberEmails = emailCalls.filter(([, init]) => {
      if (!init?.body) return false
      return (JSON.parse(init.body) as { to: string }).to === 'member@example.com'
    })
    expect(memberEmails.length).toBe(1)

    const sent = sqlite
      .prepare(`SELECT sent_at FROM email_season_continuation_sends WHERE user_id = 'member'`)
      .get() as { sent_at: string | null }
    expect(sent.sent_at).toBeNull()
  })

  it('respeita descadastro e não envia e-mail', async () => {
    const { request, sqlite, waitUntil, fetchMock } = await fixture()
    sqlite.exec(`UPDATE users SET email_unsubscribed_at = datetime('now') WHERE id = 'member'`)

    await request('/groups/group-2026/continue-season', 'owner', 'POST')
    await Promise.all(waitUntil.mock.calls.map(([p]) => p))

    const emailCalls = fetchMock.mock.calls as unknown as Array<
      [unknown, { body?: string } | undefined]
    >
    const memberEmails = emailCalls.filter(([, init]) => {
      if (!init?.body) return false
      return (JSON.parse(init.body) as { to: string }).to === 'member@example.com'
    })
    expect(memberEmails).toHaveLength(0)

    const invites = await request('/groups/season-invites', 'member')
    const body = (await invites.json()) as { invites: unknown[] }
    expect(body.invites).toHaveLength(1)
  })

  it('histórico do grupo antigo permanece intacto', async () => {
    const { request, sqlite } = await fixture()
    sqlite.exec(`
      INSERT INTO teams (id, name, slug) VALUES ('t1', 'A', 'a'), ('t2', 'B', 'b');
      INSERT INTO matches
        (id, competition_id, external_id, provider, home_team_id, away_team_id,
         start_time, status, round, home_score, away_score)
      VALUES
        ('m1', 'comp-2026', 'ext-1', 'football-data', 't1', 't2',
         '2026-05-01T19:00:00Z', 'finished', '1', 2, 1);
      INSERT INTO predictions
        (id, user_id, group_id, match_id, predicted_home_score, predicted_away_score, points_awarded)
      VALUES
        ('p1', 'member', 'group-2026', 'm1', 2, 1, 5);
      INSERT INTO leaderboard (group_id, user_id, total_points, exact_hits)
      VALUES ('group-2026', 'member', 5, 1);
    `)

    const res = await request('/groups/group-2026/continue-season', 'owner', 'POST')
    const body = (await res.json()) as { group: { id: string } }

    const oldPrediction = sqlite
      .prepare(`SELECT points_awarded FROM predictions WHERE id = 'p1'`)
      .get() as { points_awarded: number }
    expect(oldPrediction.points_awarded).toBe(5)

    const oldBoard = sqlite
      .prepare(`SELECT total_points FROM leaderboard WHERE group_id = 'group-2026' AND user_id = 'member'`)
      .get() as { total_points: number }
    expect(oldBoard.total_points).toBe(5)

    const newPredictions = sqlite
      .prepare(`SELECT id FROM predictions WHERE group_id = ?`)
      .all(body.group.id)
    expect(newPredictions).toHaveLength(0)
  })
})

it('continua o grupo antes da tabela e entrega uma vez cada convite e aviso de abertura', async () => {
  const { request, sqlite, db, waitUntil, fetchMock } = await fixture()
  sqlite.exec("UPDATE competitions SET preseason = 1 WHERE id = 'comp-2027'")
  const env = {
    DB: db,
    JWT_SECRET,
    BASE_URL: 'https://api.example.test',
    FRONTEND_URL: 'https://example.test',
    RESEND_API_KEY: 'stub',
  }
  for (let i = 0; i < 2; i++) {
    const response = await request('/groups/group-2026/continue-season', 'owner', 'POST')
    expect(response.ok).toBe(true)
    await Promise.all(waitUntil.mock.calls.map(([p]) => p))
  }
  const invitations = await request('/groups/season-invites', 'member')
  const { invites } = (await invitations.json()) as { invites: { id: string }[] }
  expect(invites).toHaveLength(1)
  const joined = await request(`/groups/season-invites/${invites[0]!.id}/accept`, 'member', 'POST')
  expect(joined.status).toBe(200)
  await sendScheduleReleaseEmails(env)
  const deliveries = () =>
    (fetchMock.mock.calls as unknown as [string, { body: string }][]).filter(([url]) =>
      String(url).startsWith('https://api.resend.com/'),
    )
  expect(deliveries()).toHaveLength(2)
  sqlite.exec(`
    INSERT INTO teams (id,name,slug) VALUES ('home','A','home'),('away','B','away');
    INSERT INTO matches (id,competition_id,external_id,provider,home_team_id,away_team_id,start_time,status,round)
    VALUES ('first','comp-2027','fixture','football-data','home','away','2027-01-27T19:00:00Z','scheduled','1');
  `)
  const now = Date.now()
  await Promise.all([sendScheduleReleaseEmails(env, now), sendScheduleReleaseEmails(env, now)])
  await sendScheduleReleaseEmails(env, now + 3600000)
  const messages = deliveries().map(
    ([, init]) => JSON.parse(init.body) as { to: string; subject: string },
  )
  expect(messages).toHaveLength(4)
  const recipients = (release: boolean) =>
    messages
      .filter((m) => m.subject.startsWith('Saiu a tabela') === release)
      .map((m) => m.to)
      .sort()
  expect(recipients(false)).toEqual(['member2@example.com', 'member@example.com'])
  expect(recipients(true)).toEqual(['member@example.com', 'owner@example.com'])
})
