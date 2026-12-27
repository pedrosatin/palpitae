/// <reference types="node" />
import type { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, it, vi } from 'vitest'
import worker from '../index'
import { signJwt } from '../auth/jwt'
import type { Env } from '../types'
import { bucketKey, DAILY_BUCKET_ROWS_WRITTEN_PER_ROW } from './limits'
import { reportD1Rows, type ReportedRows } from '../testing/d1RowsReported'
import { createSqliteD1 } from '../testing/sqliteD1'

const handles: DatabaseSync[] = []
afterEach(() => {
  for (const sqlite of handles.splice(0)) sqlite.close()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

const WRITE_SQL = /^\s*(INSERT|UPDATE|DELETE|REPLACE)\b/i
const LIMITER_SQL = /request_limits/

const PREDICTION = {
  group_id: 'group',
  match_id: 'future',
  predicted_home_score: 1,
  predicted_away_score: 0,
}

async function fixture(vars: Partial<Env> = {}) {
  const { sqlite, db } = createSqliteD1()
  handles.push(sqlite)
  sqlite.exec(`
    INSERT INTO users (id,email,provider,provider_id) VALUES
      ('heavy','heavy@example.com','google','1'),
      ('light','light@example.com','google','2');
    INSERT INTO profiles (user_id,nickname) VALUES ('heavy','Heavy'),('light','Light');
    INSERT INTO competitions (id,name,slug,status,penalty_phases)
      VALUES ('competition','League','test-league','ongoing','[]');
    INSERT INTO groups (id,name,competition_id,owner_user_id,invite_code)
      VALUES ('group','Group','competition','heavy','ABCD-EFGH');
    INSERT INTO group_members (id,group_id,user_id,role)
      VALUES ('gm1','group','heavy','owner'),('gm2','group','light','member');
    INSERT INTO teams (id,name,slug) VALUES ('home','Home','home'),('away','Away','away');
    INSERT INTO matches (id,competition_id,external_id,provider,home_team_id,away_team_id,start_time,status,round)
      VALUES ('future','competition','1','football-data','home','away','2099-01-01T00:00:00Z','scheduled','1');
  `)
  const rows = {
    read: 1,
    written: 1,
    limiter: null as ReportedRows | null,
    failOn: null as RegExp | null,
    beforePrepare: null as ((sql: string) => void) | null,
  }
  const reported = reportD1Rows(
    db,
    (sql): ReportedRows =>
      (LIMITER_SQL.test(sql) && rows.limiter) || {
        rows_read: rows.read,
        rows_written: WRITE_SQL.test(sql) ? rows.written : 0,
      },
  )
  const DB = new Proxy(reported, {
    get(target, prop) {
      if (prop === 'prepare') {
        return (sql: string) => {
          rows.beforePrepare?.(sql)
          return rows.failOn?.test(sql) ? unavailable() : target.prepare(sql)
        }
      }
      return Reflect.get(target, prop, target)
    },
  })
  const env = {
    DB,
    JWT_SECRET: 'test-secret',
    BASE_URL: 'https://api.palpitae.com.br',
    FRONTEND_URL: 'https://palpitae.com.br',
    FRONTEND_WORKER_ZONE: 'palpitae-web.pages.dev',
    FOOTBALL_API_KEY: 'test-key',
    ...vars,
  } as Env
  const tokens = Object.fromEntries(
    await Promise.all(
      ['heavy', 'light'].map(async (id) => [
        id,
        await signJwt(
          { sub: id, email: `${id}@example.com`, jti: crypto.randomUUID() },
          env.JWT_SECRET,
          3 * 86400,
        ),
      ]),
    ),
  )
  const waitUntil = vi.fn()
  const ctx = {
    waitUntil,
    passThroughOnException: vi.fn(),
    props: {},
  } as unknown as ExecutionContext
  const request = (path: string, user: string, method = 'GET', body?: unknown) =>
    worker.fetch(
      new Request(`https://api.palpitae.com.br${path}`, {
        method,
        headers: {
          Cookie: `session=${tokens[user]}`,
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '192.0.2.1',
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
      env,
      ctx,
    )
  const untilRefused = async (
    path: string,
    user: string,
    max = 20,
    method = 'GET',
    body?: unknown,
  ) => {
    for (let i = 1; i <= max; i++) {
      const response = await request(path, user, method, body)
      if (response.status === 429) return { response, attempts: i }
      expect(response.status).toBe(200)
    }
    return { response: null, attempts: max }
  }
  const dailyHits = async (user: string, kind: 'read' | 'written') => {
    const key = await bucketKey(env.JWT_SECRET, `d1_${kind}:user:${user}`)
    const row = sqlite.prepare('SELECT hits FROM request_limits WHERE bucket_key = ?').get(key) as
      | { hits: number }
      | undefined
    return row?.hits
  }
  return { sqlite, env, waitUntil, rows, request, untilRefused, dailyHits }
}

function unavailable(): D1PreparedStatement {
  const reject = () => Promise.reject(new Error('D1_ERROR: storage unavailable'))
  const statement = { bind: () => statement, first: reject, all: reject, run: reject, raw: reject }
  return statement as unknown as D1PreparedStatement
}

function freezeAt(iso: string) {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(iso))
}

describe('orçamento diário de linhas do D1 por usuário', () => {
  it('recusa com 429 o usuário que passou de 250 mil linhas lidas, sem afetar outro, e libera no dia seguinte', async () => {
    freezeAt('2026-11-13T23:50:00Z')
    const { rows, request, untilRefused } = await fixture()
    rows.read = 40_000

    const refused = await untilRefused('/auth/me', 'heavy')
    expect(refused.response?.status).toBe(429)
    expect(refused.attempts).toBeGreaterThan(1)
    expect(refused.response?.headers.get('Retry-After')).toBe(String(10 * 60))
    const body = (await refused.response?.json()) as { error: string }
    expect(body.error).toMatch(/limite diário/i)

    expect((await request('/auth/me', 'light')).status).toBe(200)

    vi.setSystemTime(new Date('2026-11-13T23:59:59Z'))
    expect((await request('/auth/me', 'heavy')).status).toBe(429)
    vi.setSystemTime(new Date('2026-11-14T00:00:00Z'))
    rows.read = 1
    expect((await request('/auth/me', 'heavy')).status).toBe(200)
  })

  it('responde Retry-After até a virada medido no mesmo instante da checagem', async () => {
    freezeAt('2026-11-13T23:50:00Z')
    const { rows, request, untilRefused } = await fixture()
    rows.read = 40_000
    expect((await untilRefused('/auth/me', 'heavy')).response?.status).toBe(429)

    vi.setSystemTime(new Date('2026-11-13T23:59:59Z'))
    rows.beforePrepare = (sql) => {
      if (/^\s*SELECT bucket_key, hits FROM request_limits/.test(sql)) {
        vi.setSystemTime(new Date('2026-11-14T00:00:00Z'))
      }
    }
    const refused = await request('/auth/me', 'heavy')
    expect(refused.status).toBe(429)
    expect(refused.headers.get('Retry-After')).toBe('1')
  })

  it('recusa com 429 o usuário que passou de 5 mil linhas escritas', async () => {
    freezeAt('2026-11-13T12:00:00Z')
    const { rows, request, untilRefused } = await fixture()
    rows.written = 2_000

    const refused = await untilRefused('/predictions', 'heavy', 20, 'PUT', PREDICTION)
    expect(refused.response?.status).toBe(429)
    expect(refused.response?.headers.get('Retry-After')).toBe(String(12 * 3600))
    expect((await request('/auth/me', 'light')).status).toBe(200)
  })

  it('usa os limites das variáveis de ambiente e volta ao padrão com valor inválido', async () => {
    freezeAt('2026-11-13T12:00:00Z')
    const configured = await fixture({ D1_DAILY_ROWS_READ_PER_USER: '50' } as Partial<Env>)
    configured.rows.read = 10
    expect((await configured.untilRefused('/auth/me', 'heavy')).response?.status).toBe(429)

    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const invalid = await fixture({ D1_DAILY_ROWS_READ_PER_USER: '50mil' } as Partial<Env>)
    invalid.rows.read = 10
    expect((await invalid.untilRefused('/auth/me', 'heavy', 10)).response).toBeNull()
    expect(error).toHaveBeenCalledWith(expect.stringContaining('D1_DAILY_ROWS_READ_PER_USER'))
  })

  it('não limita nem cobra o administrador, e mantém o limite dos demais e o por minuto', async () => {
    freezeAt('2026-11-13T12:00:00Z')
    const { rows, request, untilRefused, dailyHits } = await fixture({
      ADMIN_EMAIL: 'heavy@example.com',
      ADMIN_GOOGLE_SUB: '1',
    })
    rows.read = 300_000
    rows.written = 6_000
    expect((await untilRefused('/auth/me', 'heavy', 5)).response).toBeNull()
    for (let i = 0; i < 2; i++) {
      expect((await request('/predictions', 'heavy', 'PUT', PREDICTION)).status).toBeLessThan(300)
    }
    expect(await dailyHits('heavy', 'read')).toBeUndefined()
    expect(await dailyHits('heavy', 'written')).toBeUndefined()
    expect((await untilRefused('/auth/me', 'light', 5)).attempts).toBe(2)
    const minute = await untilRefused('/auth/me', 'heavy', 301)
    expect(await minute.response?.json()).toEqual({
      error: 'Muitas requisições. Tente novamente em instantes.',
    })
  })

  it('cobra a conta com o e-mail do administrador e outro sub do Google', async () => {
    freezeAt('2026-11-13T12:00:00Z')
    const { rows, untilRefused } = await fixture({
      ADMIN_EMAIL: 'heavy@example.com',
      ADMIN_GOOGLE_SUB: 'outro',
    })
    rows.read = 300_000
    expect((await untilRefused('/auth/me', 'heavy', 5)).attempts).toBe(2)
  })

  it('deixa o usuário sem orçamento sair da conta', async () => {
    freezeAt('2026-11-13T12:00:00Z')
    const { rows, request, untilRefused } = await fixture()
    rows.read = 100_000
    expect((await untilRefused('/auth/me', 'heavy')).response?.status).toBe(429)

    expect((await request('/auth/logout', 'heavy', 'POST')).status).toBe(200)
  })

  it('com o balde indisponível, deixa a leitura passar e recusa a escrita', async () => {
    freezeAt('2026-11-13T12:00:00Z')
    const { rows, request } = await fixture()
    rows.failOn = /request_limits/

    vi.spyOn(console, 'error').mockImplementation(() => {})
    expect((await request('/auth/me', 'heavy')).status).toBe(200)
    const write = await request('/predictions', 'heavy', 'PUT', PREDICTION)
    expect(write.status).toBe(503)
  })

  it('conta todas as linhas da classificação ao mudar points_classified no grupo', async () => {
    freezeAt('2026-11-13T12:00:00Z')
    const blocked = await fixture({ D1_DAILY_ROWS_WRITTEN_PER_USER: '2' } as Partial<Env>)
    blocked.sqlite.exec(`
      INSERT INTO predictions (id,group_id,match_id,user_id,predicted_home_score,predicted_away_score)
      VALUES ('p1','group','future','heavy',1,0),('p2','group','future','light',2,1);
    `)
    const refused = await blocked.request('/groups/group', 'heavy', 'PATCH', {
      points_classified: 3,
    })
    expect(refused.status).toBe(429)
    const unchanged = blocked.sqlite
      .prepare('SELECT points_classified FROM groups WHERE id = ?')
      .get('group') as { points_classified: number }
    expect(unchanged.points_classified).not.toBe(3)

    const allowed = await fixture({ D1_DAILY_ROWS_WRITTEN_PER_USER: '3' } as Partial<Env>)
    allowed.sqlite.exec(`
      INSERT INTO predictions (id,group_id,match_id,user_id,predicted_home_score,predicted_away_score)
      VALUES ('p1','group','future','heavy',1,0),('p2','group','future','light',2,1);
    `)
    expect(
      (await allowed.request('/groups/group', 'heavy', 'PATCH', { points_classified: 3 })).status,
    ).toBe(200)
  })
})

describe('linhas que o balde diário grava', () => {
  it.each(['GET', 'HEAD'])(
    '%s autenticado grava só o minuto e o dia, inclusive com saldo existente',
    async (method) => {
      freezeAt('2026-11-13T12:00:00Z')
      const { sqlite, request, waitUntil } = await fixture()
      sqlite.exec(`
      CREATE TABLE writes (key TEXT);
      CREATE TRIGGER count_insert AFTER INSERT ON request_limits BEGIN
        INSERT INTO writes VALUES (NEW.bucket_key);
      END;
      CREATE TRIGGER count_update AFTER UPDATE ON request_limits BEGIN
        INSERT INTO writes VALUES (NEW.bucket_key);
      END;
    `)
      const counts = []
      for (let i = 0; i < 2; i++) {
        expect((await request('/auth/me', 'heavy', method)).status).toBe(200)
        await Promise.all(waitUntil.mock.calls.map(([task]) => task))
        counts.push(
          sqlite.prepare('SELECT count(*) AS n, count(DISTINCT key) AS keys FROM writes').get(),
        )
      }
      expect(counts).toEqual([
        { n: 2, keys: 2 },
        { n: 4, keys: 2 },
      ])
    },
  )

  it('GET só de leitura não grava a linha de escrita nem gasta o orçamento de escrita', async () => {
    freezeAt('2026-11-13T12:00:00Z')
    const { rows, request, dailyHits } = await fixture({
      D1_DAILY_ROWS_WRITTEN_PER_USER: '3',
    } as Partial<Env>)
    rows.written = 1

    for (let i = 0; i < 10; i++) expect((await request('/auth/me', 'heavy')).status).toBe(200)

    expect(await dailyHits('heavy', 'written')).toBeUndefined()
    expect(await dailyHits('heavy', 'read')).toBeGreaterThan(0)
  })

  it('a leitura responde sem esperar a cobrança do dia, e a gravação espera', async () => {
    const { waitUntil, request } = await fixture()
    expect((await request('/auth/me', 'heavy')).status).toBe(200)
    expect(waitUntil).toHaveBeenCalledTimes(1)
    expect((await request('/predictions', 'heavy', 'PUT', PREDICTION)).status).toBe(200)
    expect(waitUntil).toHaveBeenCalledTimes(1)
  })

  it('as consultas do próprio limitador ficam fora da medição', async () => {
    freezeAt('2026-11-13T12:00:00Z')
    const { rows, request, dailyHits } = await fixture()
    rows.limiter = { rows_read: 10_000, rows_written: 10_000 }

    expect((await request('/auth/me', 'heavy')).status).toBe(200)
    expect((await request('/auth/me', 'heavy')).status).toBe(200)

    expect(await dailyHits('heavy', 'read')).toBeLessThan(10_000)
    expect(await dailyHits('heavy', 'written')).toBeUndefined()
  })

  it('requisição que só escreve grava só a linha de escrita, com o custo da gravação', async () => {
    freezeAt('2026-11-13T12:00:00Z')
    const { rows, request, dailyHits } = await fixture()
    rows.read = 0
    rows.written = 3

    expect((await request('/predictions', 'heavy', 'PUT', PREDICTION)).status).toBe(200)

    expect(await dailyHits('heavy', 'read')).toBeUndefined()
    const written = (await dailyHits('heavy', 'written')) ?? 0
    expect(written).toBeGreaterThanOrEqual(3 + DAILY_BUCKET_ROWS_WRITTEN_PER_ROW)
    expect((written - DAILY_BUCKET_ROWS_WRITTEN_PER_ROW) % 3).toBe(0)
  })

  it('requisição que lê e escreve grava as duas linhas, com o custo das duas gravações', async () => {
    freezeAt('2026-11-13T12:00:00Z')
    const { rows, request, dailyHits } = await fixture()
    rows.read = 1
    rows.written = 3

    expect((await request('/predictions', 'heavy', 'PUT', PREDICTION)).status).toBe(200)

    expect(await dailyHits('heavy', 'read')).toBeGreaterThan(0)
    const written = (await dailyHits('heavy', 'written')) ?? 0
    expect((written - 2 * DAILY_BUCKET_ROWS_WRITTEN_PER_ROW) % 3).toBe(0)
    expect(written).toBeGreaterThanOrEqual(3 + 2 * DAILY_BUCKET_ROWS_WRITTEN_PER_ROW)
  })
})

describe('custo fixo de leituras baratas e orçamento diário anônimo', () => {
  it('corta conta que só faz leituras baratas antes de passar da parcela diária de escrita', async () => {
    freezeAt('2026-11-13T12:00:00Z')
    const { sqlite, env, rows, request, untilRefused } = await fixture({
      D1_DAILY_ROWS_READ_PER_USER: '2000',
    } as Partial<Env>)
    rows.read = 2

    const refused = await untilRefused('/auth/me', 'heavy', 20)
    expect(refused.response?.status).toBe(429)
    expect(refused.attempts).toBeLessThanOrEqual(11)
    expect(refused.response?.headers.get('Retry-After')).toBe(String(12 * 3600))
    const body = (await refused.response?.json()) as { error: string }
    expect(body.error).toMatch(/limite diário/i)
    const minuteKey = await bucketKey(env.JWT_SECRET, 'read:user:heavy')
    const minuteRow = sqlite
      .prepare('SELECT hits FROM request_limits WHERE bucket_key = ?')
      .get(minuteKey) as { hits: number }
    expect(minuteRow.hits * 2 * DAILY_BUCKET_ROWS_WRITTEN_PER_ROW).toBeLessThanOrEqual(40)
    expect((await request('/auth/me', 'light')).status).toBe(200)
  })

  it('mantém logout e logout-all funcionando com o orçamento diário esgotado', async () => {
    freezeAt('2026-11-13T12:00:00Z')
    const { env, rows, request, untilRefused } = await fixture({
      D1_DAILY_ROWS_READ_PER_USER: '2000',
    } as Partial<Env>)
    rows.read = 2

    expect((await untilRefused('/auth/me', 'heavy', 20)).response?.status).toBe(429)

    const logoutAll = await worker.fetch(
      new Request('https://api.palpitae.com.br/auth/logout-all', {
        method: 'POST',
        headers: {
          Origin: env.FRONTEND_URL,
          Cookie: `session=${await signJwt(
            { sub: 'heavy', email: 'heavy@example.com', jti: crypto.randomUUID() },
            env.JWT_SECRET,
            3 * 86400,
          )}`,
        },
      }),
      env,
      {
        waitUntil: vi.fn(),
        passThroughOnException: vi.fn(),
        props: {},
      } as unknown as ExecutionContext,
    )
    expect(logoutAll.status).toBe(200)
    expect((await request('/groups', 'heavy')).status).toBe(401)
  })

  it('reserva o último saldo anônimo antes de liberar duas chamadas simultâneas', async () => {
    const { env, sqlite } = await fixture({ D1_DAILY_ROWS_WRITTEN_PER_ANON: '4' })
    const batch = env.DB.batch.bind(env.DB)
    let release!: () => void
    const barrier = new Promise<void>((resolve) => {
      release = resolve
    })
    let arrivals = 0
    const synchronizedBatch = async <T>(statements: D1PreparedStatement[]) => {
      const result = await batch<T>(statements)
      if (++arrivals === 2) release()
      await barrier
      return result
    }
    env.DB = new Proxy(env.DB, {
      get: (target, prop) => (prop === 'batch' ? synchronizedBatch : Reflect.get(target, prop)),
    })
    const pending: Promise<unknown>[] = []
    const ctx = {
      waitUntil: (task: Promise<unknown>) => pending.push(task),
    } as unknown as ExecutionContext
    const get = () =>
      worker.fetch(
        new Request('https://api.palpitae.com.br/public/competitions', {
          headers: { 'CF-Connecting-IP': '198.51.100.1' },
        }),
        env,
        ctx,
      )
    const responses = await Promise.all([get(), get()])
    await Promise.all(pending)
    expect(responses.map((r) => r.status).sort((a, b) => a - b)).toEqual([200, 429])
    const key = await bucketKey(env.JWT_SECRET, 'd1_written:ip:198.51.100.1')
    expect(sqlite.prepare('SELECT hits FROM request_limits WHERE bucket_key = ?').get(key)).toEqual(
      { hits: 4 },
    )
  })

  it('corta cliente anônimo direto no orçamento diário sem afetar outro IP e libera na virada', async () => {
    freezeAt('2026-11-13T23:50:00Z')
    const { sqlite, env } = await fixture({
      D1_DAILY_ROWS_WRITTEN_PER_ANON: '40',
    } as Partial<Env>)
    const ctx = {
      waitUntil: vi.fn(),
      passThroughOnException: vi.fn(),
      props: {},
    } as unknown as ExecutionContext
    const anon = (ip: string) =>
      worker.fetch(
        new Request('https://api.palpitae.com.br/public/competitions', {
          headers: { 'CF-Connecting-IP': ip },
        }),
        env,
        ctx,
      )

    let refused: Response | null = null
    let attempts = 0
    for (let i = 1; i <= 20; i++) {
      attempts = i
      const res = await anon('198.51.100.1')
      if (res.status === 429) {
        refused = res
        break
      }
      expect(res.status).toBe(200)
    }

    expect(refused?.status).toBe(429)
    expect(attempts).toBe(11)
    expect(refused?.headers.get('Retry-After')).toBe(String(10 * 60))
    const body = (await refused?.json()) as { error: string }
    expect(body.error).toMatch(/limite diário/i)

    const minuteKey = await bucketKey(env.JWT_SECRET, 'read:ip:198.51.100.1')
    const dailyKey = await bucketKey(env.JWT_SECRET, 'd1_written:ip:198.51.100.1')
    const readHits = (key: string) =>
      (
        sqlite.prepare('SELECT hits FROM request_limits WHERE bucket_key = ?').get(key) as {
          hits: number
        }
      ).hits
    const minuteBefore = readHits(minuteKey)
    const dailyBefore = readHits(dailyKey)
    expect((await anon('198.51.100.1')).status).toBe(429)
    expect(readHits(minuteKey)).toBe(minuteBefore)
    expect(readHits(dailyKey)).toBe(dailyBefore)

    expect((await anon('198.51.100.2')).status).toBe(200)

    vi.setSystemTime(new Date('2026-11-14T00:00:00Z'))
    expect((await anon('198.51.100.1')).status).toBe(200)
  })

  it('corta Worker de terceiro no orçamento diário e em 300/min sem afetar o site ou IP direto', async () => {
    freezeAt('2026-11-13T12:00:00Z')
    const { env } = await fixture({
      D1_DAILY_ROWS_WRITTEN_PER_ANON: '40',
    } as Partial<Env>)
    const ctx = {
      waitUntil: vi.fn(),
      passThroughOnException: vi.fn(),
      props: {},
    } as unknown as ExecutionContext
    const call = (headers: Record<string, string>) =>
      worker.fetch(
        new Request('https://api.palpitae.com.br/public/competitions', { headers }),
        env,
        ctx,
      )
    const thirdParty = {
      'CF-Worker': 'terceiro.workers.dev',
      'CF-Connecting-IP': '2a06:98c0:3600::103',
    }

    let refused: Response | null = null
    let attempts = 0
    for (let i = 1; i <= 20; i++) {
      attempts = i
      const res = await call(thirdParty)
      if (res.status === 429) {
        refused = res
        break
      }
      expect(res.status).toBe(200)
    }

    expect(refused?.status).toBe(429)
    expect(attempts).toBe(11)
    const body = (await refused?.json()) as { error: string }
    expect(body.error).toMatch(/limite diário/i)

    expect((await call({ 'CF-Connecting-IP': '198.51.100.9' })).status).toBe(200)
    expect(
      (
        await call({
          'CF-Worker': 'palpitae-web.pages.dev',
          'CF-Connecting-IP': '2a06:98c0:3600::103',
        })
      ).status,
    ).toBe(200)

    const rateFixture = await fixture({
      D1_DAILY_ROWS_WRITTEN_PER_ANON: '50000',
    } as Partial<Env>)
    const rateCall = () =>
      worker.fetch(
        new Request('https://api.palpitae.com.br/public/competitions', { headers: thirdParty }),
        rateFixture.env,
        ctx,
      )
    for (let i = 0; i < 300; i++) {
      expect((await rateCall()).status).toBe(200)
    }
    const overMinute = await rateCall()
    expect(overMinute.status).toBe(429)
    expect(((await overMinute.json()) as { error: string }).error).toMatch(/Muitas requisições/)
  })

  it('conta as gravações da rota no orçamento diário anônimo', async () => {
    freezeAt('2026-11-13T12:00:00Z')
    const { env, rows } = await fixture({
      D1_DAILY_ROWS_WRITTEN_PER_ANON_OAUTH: '20',
    } as Partial<Env>)
    rows.written = 2
    const ctx = {
      waitUntil: vi.fn(),
      passThroughOnException: vi.fn(),
      props: {},
    } as unknown as ExecutionContext
    const call = () =>
      worker.fetch(
        new Request('https://api.palpitae.com.br/auth/passkeys/login/options', {
          method: 'POST',
          headers: {
            Origin: env.FRONTEND_URL,
            'CF-Connecting-IP': '198.51.100.44',
          },
        }),
        env,
        ctx,
      )

    for (let i = 0; i < 3; i++) {
      expect((await call()).status).toBe(200)
    }
    const refused = await call()
    expect(refused.status).toBe(429)
    expect(((await refused.json()) as { error: string }).error).toMatch(/limite diário/i)
  })

  it('orçamento comum esgotado no IP não bloqueia rotas de login no mesmo IP', async () => {
    freezeAt('2026-11-13T12:00:00Z')
    const { env } = await fixture({
      D1_DAILY_ROWS_WRITTEN_PER_ANON: '40',
      GOOGLE_CLIENT_ID: 'google-client-id',
    } as Partial<Env>)
    const ctx = {
      waitUntil: vi.fn(),
      passThroughOnException: vi.fn(),
      props: {},
    } as unknown as ExecutionContext
    const ip = '198.51.100.77'
    const call = (path: string, method = 'GET', extraHeaders: Record<string, string> = {}) =>
      worker.fetch(
        new Request(`https://api.palpitae.com.br${path}`, {
          method,
          headers: { 'CF-Connecting-IP': ip, ...extraHeaders },
        }),
        env,
        ctx,
      )

    for (let i = 0; i < 10; i++) {
      expect((await call('/public/competitions')).status).toBe(200)
    }
    expect((await call('/public/competitions')).status).toBe(429)
    expect((await call('/auth/me')).status).toBe(429)

    expect((await call('/auth/google')).status).toBe(302)
    expect((await call('/auth/google/one-tap')).status).toBe(200)
    expect(
      (await call('/auth/passkeys/login/options', 'POST', { Origin: env.FRONTEND_URL })).status,
    ).toBe(200)
  })

  it('orçamento diário de login corta o próprio IP sem bloquear leituras comuns nem outro IP', async () => {
    freezeAt('2026-11-13T23:50:00Z')
    const { sqlite, env } = await fixture({
      D1_DAILY_ROWS_WRITTEN_PER_ANON_OAUTH: '20',
      GOOGLE_CLIENT_ID: 'google-client-id',
    } as Partial<Env>)
    const ctx = {
      waitUntil: vi.fn(),
      passThroughOnException: vi.fn(),
      props: {},
    } as unknown as ExecutionContext
    const call = (path: string, ip: string) =>
      worker.fetch(
        new Request(`https://api.palpitae.com.br${path}`, {
          headers: { 'CF-Connecting-IP': ip },
        }),
        env,
        ctx,
      )

    for (let i = 0; i < 5; i++) {
      expect((await call('/auth/google/one-tap', '198.51.100.88')).status).toBe(200)
    }
    const refused = await call('/auth/google/one-tap', '198.51.100.88')
    expect(refused.status).toBe(429)
    expect(refused.headers.get('Retry-After')).toBe(String(10 * 60))
    const body = (await refused.json()) as { error: string }
    expect(body.error).toMatch(/limite diário/i)

    const oauthDailyKey = await bucketKey(env.JWT_SECRET, 'd1_written_oauth:ip:198.51.100.88')
    const hitsBefore = (
      sqlite.prepare('SELECT hits FROM request_limits WHERE bucket_key = ?').get(oauthDailyKey) as {
        hits: number
      }
    ).hits
    expect((await call('/auth/google', '198.51.100.88')).status).toBe(429)
    const hitsAfter = (
      sqlite.prepare('SELECT hits FROM request_limits WHERE bucket_key = ?').get(oauthDailyKey) as {
        hits: number
      }
    ).hits
    expect(hitsAfter).toBe(hitsBefore)

    expect((await call('/public/competitions', '198.51.100.88')).status).toBe(200)
    expect((await call('/auth/google/one-tap', '198.51.100.89')).status).toBe(200)
  })
})
