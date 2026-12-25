import type { DatabaseSync } from 'node:sqlite'
import { Hono } from 'hono'
import { afterEach, describe, expect, it } from 'vitest'
import { signJwt } from '../auth/jwt'
import worker from '../index'
import { createSqliteD1 } from '../testing/sqliteD1'
import { withSessionAccounts } from '../testing/session'
import type { AppContext, Env } from '../types'
import { notificationsRouter } from './router'
import { signUnsubToken } from './unsubscribeToken'

const JWT_SECRET = 'test-secret-notifications'

type Captured = {
  sqls: string[]
  binds: unknown[][]
  row?: { email_unsubscribed_at: string | null }
}

function fakeDb(captured: Captured) {
  return {
    prepare(sql: string) {
      captured.sqls.push(sql)
      const stmt = {
        bind(...args: unknown[]) {
          captured.binds.push(args)
          return stmt
        },
        async run() {
          return { success: true, meta: { changes: 1 } }
        },
        async first<T>() {
          return (captured.row ?? null) as T | null
        },
      }
      return stmt
    },
  } as unknown as D1Database
}

function fakeEnv(db: D1Database): AppContext['Bindings'] {
  return {
    JWT_SECRET,
    GOOGLE_CLIENT_ID: 'cid',
    GOOGLE_CLIENT_SECRET: 'csec',
    BASE_URL: 'http://localhost:8787',
    FRONTEND_URL: 'http://localhost:5173',
    FOOTBALL_API_KEY: 'fk',
    RESEND_API_KEY: 'rk',
    DB: withSessionAccounts(db, { 'user-1': 'u@x.com' }),
  }
}

function app() {
  const a = new Hono<AppContext>()
  a.route('/notifications', notificationsRouter)
  return a
}

async function authHeaders() {
  const token = await signJwt({ sub: 'user-1', email: 'u@x.com' }, JWT_SECRET, 3600)
  return new Headers({ Cookie: `session=${token}` })
}

describe('notifications router — unsubscribe', () => {
  it('GET /unsubscribe with a valid token shows confirmation form and does not mutate', async () => {
    const captured: Captured = { sqls: [], binds: [] }
    const token = await signUnsubToken('user-42', JWT_SECRET)

    const res = await app().fetch(
      new Request(`http://localhost/notifications/unsubscribe?token=${token}`),
      fakeEnv(fakeDb(captured)),
    )

    expect(res.status).toBe(200)
    const text = await res.text()
    expect(text).toContain('<form')
    expect(text).toContain(token)
    expect(captured.sqls).toHaveLength(0)
  })

  it('GET /unsubscribe without a token returns 400', async () => {
    const res = await app().fetch(
      new Request('http://localhost/notifications/unsubscribe'),
      fakeEnv(fakeDb({ sqls: [], binds: [] })),
    )
    expect(res.status).toBe(400)
  })

  it('GET /unsubscribe with a tampered token returns 400 and writes nothing', async () => {
    const captured: Captured = { sqls: [], binds: [] }
    const res = await app().fetch(
      new Request('http://localhost/notifications/unsubscribe?token=abc.def'),
      fakeEnv(fakeDb(captured)),
    )
    expect(res.status).toBe(400)
    expect(captured.sqls).toHaveLength(0)
  })

  it('POST /unsubscribe (one-click) with a valid token returns 200', async () => {
    const captured: Captured = { sqls: [], binds: [] }
    const token = await signUnsubToken('user-7', JWT_SECRET)

    const res = await app().fetch(
      new Request(`http://localhost/notifications/unsubscribe?token=${token}`, {
        method: 'POST',
      }),
      fakeEnv(fakeDb(captured)),
    )

    expect(res.status).toBe(200)
    expect(await res.text()).toBe('unsubscribed')
    expect(captured.binds[0]).toEqual(['user-7'])
  })
})

describe('notifications router — preferences', () => {
  it('GET /preferences requires auth', async () => {
    const res = await app().fetch(
      new Request('http://localhost/notifications/preferences'),
      fakeEnv(fakeDb({ sqls: [], binds: [] })),
    )
    expect(res.status).toBe(401)
  })

  it('GET /preferences returns round_reminders=true when not unsubscribed', async () => {
    const res = await app().fetch(
      new Request('http://localhost/notifications/preferences', {
        headers: await authHeaders(),
      }),
      fakeEnv(fakeDb({ sqls: [], binds: [], row: { email_unsubscribed_at: null } })),
    )
    expect(res.status).toBe(200)
    await expect(res.json()).resolves.toEqual({ round_reminders: true })
  })

  it('GET /preferences returns round_reminders=false when unsubscribed', async () => {
    const res = await app().fetch(
      new Request('http://localhost/notifications/preferences', {
        headers: await authHeaders(),
      }),
      fakeEnv(
        fakeDb({
          sqls: [],
          binds: [],
          row: { email_unsubscribed_at: '2026-06-21T10:00:00Z' },
        }),
      ),
    )
    await expect(res.json()).resolves.toEqual({ round_reminders: false })
  })

  it('PATCH /preferences {round_reminders:true} re-subscribes (sets NULL)', async () => {
    const captured: Captured = { sqls: [], binds: [] }
    const res = await app().fetch(
      new Request('http://localhost/notifications/preferences', {
        method: 'PATCH',
        headers: new Headers([...(await authHeaders()), ['Content-Type', 'application/json']]),
        body: JSON.stringify({ round_reminders: true }),
      }),
      fakeEnv(fakeDb(captured)),
    )
    expect(res.status).toBe(200)
    await expect(res.json()).resolves.toEqual({ round_reminders: true })
    expect(captured.sqls.some((s) => s.includes('email_unsubscribed_at = NULL'))).toBe(true)
  })

  it('PATCH /preferences {round_reminders:false} opts out', async () => {
    const captured: Captured = { sqls: [], binds: [] }
    const res = await app().fetch(
      new Request('http://localhost/notifications/preferences', {
        method: 'PATCH',
        headers: new Headers([...(await authHeaders()), ['Content-Type', 'application/json']]),
        body: JSON.stringify({ round_reminders: false }),
      }),
      fakeEnv(fakeDb(captured)),
    )
    await expect(res.json()).resolves.toEqual({ round_reminders: false })
    expect(captured.sqls.some((s) => s.includes("email_unsubscribed_at = datetime('now')"))).toBe(
      true,
    )
  })

  it('PATCH /preferences rejects a non-boolean body', async () => {
    const res = await app().fetch(
      new Request('http://localhost/notifications/preferences', {
        method: 'PATCH',
        headers: new Headers([...(await authHeaders()), ['Content-Type', 'application/json']]),
        body: JSON.stringify({ round_reminders: 'yes' }),
      }),
      fakeEnv(fakeDb({ sqls: [], binds: [] })),
    )
    expect(res.status).toBe(400)
  })
})

describe('descadastro pela API completa (cabeçalhos e origem)', () => {
  const handles: DatabaseSync[] = []
  afterEach(() => {
    for (const sqlite of handles.splice(0)) sqlite.close()
  })

  function setupWorker() {
    const { sqlite, db } = createSqliteD1()
    handles.push(sqlite)
    sqlite.exec(`
      INSERT INTO users (id, email, provider, provider_id)
      VALUES ('u-unsub', 'unsub@test.com', 'google', 'u-unsub');
    `)
    const env = {
      DB: db,
      JWT_SECRET,
      BASE_URL: 'https://api.test',
      FRONTEND_URL: 'https://front.test',
    } as Env
    const ctx = {
      waitUntil() {},
      passThroughOnException() {},
      props: {},
    } as unknown as ExecutionContext
    return { sqlite, env, ctx }
  }

  it('GET /notifications/unsubscribe envia Referrer-Policy same-origin sem mudar as demais rotas', async () => {
    const { env, ctx } = setupWorker()
    const token = await signUnsubToken('u-unsub', JWT_SECRET)

    const unsubRes = await worker.fetch(
      new Request(`https://api.test/notifications/unsubscribe?token=${token}`, {
        headers: { 'CF-Connecting-IP': '192.0.2.1' },
      }),
      env,
      ctx,
    )
    expect(unsubRes.status).toBe(200)
    expect(unsubRes.headers.get('Referrer-Policy')).toBe('same-origin')

    const healthRes = await worker.fetch(new Request('https://api.test/health'), env, ctx)
    expect(healthRes.status).toBe(200)
    expect(healthRes.headers.get('Referrer-Policy')).toBe('no-referrer')
  })

  it('POST do botão no navegador cancela os lembretes e devolve confirmação em português', async () => {
    const { sqlite, env, ctx } = setupWorker()
    const token = await signUnsubToken('u-unsub', JWT_SECRET)

    const res = await worker.fetch(
      new Request(`https://api.test/notifications/unsubscribe?token=${token}`, {
        method: 'POST',
        headers: {
          Origin: 'https://api.test',
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Content-Type': 'application/x-www-form-urlencoded',
          'CF-Connecting-IP': '192.0.2.1',
        },
        body: '',
      }),
      env,
      ctx,
    )

    expect(res.status).toBe(200)
    expect(res.headers.get('Content-Type')).toContain('text/html')
    const html = await res.text()
    expect(html).toContain('Lembretes cancelados')
    const row = sqlite
      .prepare('SELECT email_unsubscribed_at FROM users WHERE id = ?')
      .get('u-unsub') as { email_unsubscribed_at: string | null }
    expect(row.email_unsubscribed_at).not.toBeNull()
  })

  it('POST de um clique (RFC 8058) continua devolvendo texto unsubscribed', async () => {
    const { sqlite, env, ctx } = setupWorker()
    const token = await signUnsubToken('u-unsub', JWT_SECRET)

    const res = await worker.fetch(
      new Request(`https://api.test/notifications/unsubscribe?token=${token}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'CF-Connecting-IP': '192.0.2.1',
        },
        body: 'List-Unsubscribe=One-Click',
      }),
      env,
      ctx,
    )

    expect(res.status).toBe(200)
    expect(res.headers.get('Content-Type')).toContain('text/plain')
    expect(await res.text()).toBe('unsubscribed')
    const row = sqlite
      .prepare('SELECT email_unsubscribed_at FROM users WHERE id = ?')
      .get('u-unsub') as { email_unsubscribed_at: string | null }
    expect(row.email_unsubscribed_at).not.toBeNull()
  })

  it('continua recusando Origin null e origem de outro site em mutações', async () => {
    const { sqlite, env, ctx } = setupWorker()
    const token = await signUnsubToken('u-unsub', JWT_SECRET)

    for (const origin of ['null', 'https://outro.example']) {
      const res = await worker.fetch(
        new Request(`https://api.test/notifications/unsubscribe?token=${token}`, {
          method: 'POST',
          headers: {
            Origin: origin,
            'CF-Connecting-IP': '192.0.2.1',
          },
        }),
        env,
        ctx,
      )
      expect(res.status).toBe(403)
    }

    const row = sqlite
      .prepare('SELECT email_unsubscribed_at FROM users WHERE id = ?')
      .get('u-unsub') as { email_unsubscribed_at: string | null }
    expect(row.email_unsubscribed_at).toBeNull()
  })
})
