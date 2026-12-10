import { afterEach, describe, expect, it } from 'vitest'
import { signJwt } from '../auth/jwt'
import worker from '../index'
import { createSqliteD1 } from '../testing/sqliteD1'
import type { Env } from '../types'

const handles: ReturnType<typeof createSqliteD1>['sqlite'][] = []
afterEach(() => {
  for (const sqlite of handles.splice(0)) sqlite.close()
})

async function setup() {
  const { sqlite, db } = createSqliteD1()
  handles.push(sqlite)
  sqlite.exec(`
    INSERT INTO users (id,email,provider,provider_id) VALUES
      ('a','a@test.com','google','a'), ('b','b@test.com','google','b'), ('x','x@test.com','google','x');
    INSERT INTO competitions (id,name,slug,status) VALUES ('c','C','test-c','ongoing');
    INSERT INTO teams (id,name,slug) VALUES ('h','H','h'), ('v','V','v');
    INSERT INTO matches (id,competition_id,external_id,provider,home_team_id,away_team_id,start_time,status,round)
      VALUES ('m1','c','e1','test','h','v','2099-01-01T00:00:00Z','scheduled','1');
  `)
  const env = {
    DB: db,
    JWT_SECRET: 'test-secret',
    BASE_URL: 'https://api.palpitae.com.br',
    FRONTEND_URL: 'https://palpitae.com.br',
    FRONTEND_WORKER_ZONE: 'palpitae-web.pages.dev',
  } as Env
  const tokens: Record<string, string> = {}
  for (const id of ['a', 'b', 'x']) {
    tokens[id] = await signJwt(
      { sub: id, email: `${id}@test.com`, jti: crypto.randomUUID() },
      env.JWT_SECRET,
      3600,
    )
  }
  const ctx = {
    waitUntil: () => {},
    passThroughOnException: () => {},
    props: {},
  } as unknown as ExecutionContext
  async function request(userId: string, method: string, path: string, body?: unknown) {
    const init: RequestInit = {
      method,
      headers: { Cookie: `session=${tokens[userId]}`, 'Content-Type': 'application/json' },
    }
    if (body !== undefined) init.body = JSON.stringify(body)
    return worker.fetch(new Request(`https://api.palpitae.com.br${path}`, init), env, ctx)
  }
  async function createGroup(userId: string, body: Record<string, unknown>) {
    const res = await request(userId, 'POST', '/groups', {
      name: 'Grupo',
      competition_id: 'c',
      ...body,
    })
    expect(res.status).toBe(201)
    return ((await res.json()) as { group: { id: string } }).group.id
  }
  return { sqlite, request, createGroup }
}

function flagRow(sqlite: ReturnType<typeof createSqliteD1>['sqlite'], groupId: string) {
  return sqlite
    .prepare('SELECT double_match_enabled AS n FROM groups WHERE id = ?')
    .get(groupId) as { n: number }
}

describe('jogo em dobro configurável: criação e leitura', () => {
  it('nasce ligado por padrão e grava 0 quando o admin desliga na criação', async () => {
    const { sqlite, createGroup } = await setup()
    const onId = await createGroup('a', {})
    expect(flagRow(sqlite, onId).n).toBe(1)

    const offId = await createGroup('a', { double_match_enabled: false })
    expect(flagRow(sqlite, offId).n).toBe(0)
  })

  it('GET /groups/:id expõe o flag como boolean', async () => {
    const { request, createGroup } = await setup()
    const offId = await createGroup('a', { double_match_enabled: false })
    const offRes = await request('a', 'GET', `/groups/${offId}`)
    expect(offRes.status).toBe(200)
    expect(((await offRes.json()) as { group: { double_match_enabled: boolean } }).group)
      .toMatchObject({ double_match_enabled: false })

    const onId = await createGroup('a', {})
    const onRes = await request('a', 'GET', `/groups/${onId}`)
    expect(((await onRes.json()) as { group: { double_match_enabled: boolean } }).group)
      .toMatchObject({ double_match_enabled: true })
  })
})

describe('jogo em dobro configurável: edição pelo admin', () => {
  it('o admin desliga e religa, e a resposta devolve o flag', async () => {
    const { sqlite, request, createGroup } = await setup()
    const groupId = await createGroup('a', {})

    const off = await request('a', 'PATCH', `/groups/${groupId}`, {
      double_match_enabled: false,
    })
    expect(off.status).toBe(200)
    expect(await off.json()).toMatchObject({
      group: { id: groupId, double_match_enabled: false },
    })
    expect(flagRow(sqlite, groupId).n).toBe(0)

    const on = await request('a', 'PATCH', `/groups/${groupId}`, {
      double_match_enabled: true,
    })
    expect(on.status).toBe(200)
    expect(await on.json()).toMatchObject({
      group: { id: groupId, double_match_enabled: true },
    })
    expect(flagRow(sqlite, groupId).n).toBe(1)
  })

  it('membro que não é o admin recebe 403', async () => {
    const { sqlite, request, createGroup } = await setup()
    const groupId = await createGroup('a', {})
    sqlite.exec(`INSERT INTO group_members (id,group_id,user_id) VALUES ('mb','${groupId}','b')`)

    const res = await request('b', 'PATCH', `/groups/${groupId}`, {
      double_match_enabled: false,
    })
    expect(res.status).toBe(403)
    expect(await res.json()).toEqual({ error: 'Apenas o administrador pode editar o grupo' })
    expect(flagRow(sqlite, groupId).n).toBe(1)
  })
})

describe('jogo em dobro configurável: escolha segue o flag', () => {
  it('desligado recusa a escolha; religado aceita de volta, sem migrar nada', async () => {
    const { request, createGroup } = await setup()
    const groupId = await createGroup('a', { double_match_enabled: false })

    const refused = await request('a', 'PUT', '/predictions/double', {
      group_id: groupId,
      match_id: 'm1',
    })
    expect(refused.status).toBe(422)
    expect(await refused.json()).toEqual({
      error: 'O jogo em dobro está desligado neste grupo',
    })

    await request('a', 'PATCH', `/groups/${groupId}`, { double_match_enabled: true })
    const accepted = await request('a', 'PUT', '/predictions/double', {
      group_id: groupId,
      match_id: 'm1',
    })
    expect(accepted.status).toBe(200)
  })
})
