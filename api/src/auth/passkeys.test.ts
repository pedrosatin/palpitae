/// <reference types="node" />
import type { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, it, vi } from 'vitest'
import worker from '../index'
import { createSqliteD1 } from '../testing/sqliteD1'
import { createSoftAuthenticator } from '../testing/webauthnSoftAuth'
import type { Env } from '../types'
import { signJwt, verifyJwt } from './jwt'
import { MAX_PASSKEYS_PER_USER, PASSKEY_LOGIN_COOKIE, PASSKEY_REGISTER_COOKIE } from './passkeys'

const SECRET = 'test-secret-passkeys'
const API = 'https://api.palpitae.com.br'
const FRONT = 'https://palpitae.com.br'
const RP_ID = 'palpitae.com.br'

const handles: DatabaseSync[] = []
afterEach(() => {
  for (const sqlite of handles.splice(0)) sqlite.close()
})

async function fixture(seedExtra?: (sqlite: DatabaseSync) => void) {
  const { sqlite, db } = createSqliteD1()
  handles.push(sqlite)
  sqlite.exec(`
    INSERT INTO users (id, email, provider, provider_id) VALUES
      ('user-1', 'one@example.com', 'google', 'g1'),
      ('user-2', 'two@example.com', 'google', 'g2');
    INSERT INTO profiles (user_id, nickname) VALUES ('user-1', 'One');
  `)
  seedExtra?.(sqlite)
  const writeDataPoint = vi.fn()
  const env = {
    DB: db,
    JWT_SECRET: SECRET,
    BASE_URL: API,
    FRONTEND_URL: FRONT,
    GOOGLE_CLIENT_ID: 'cid',
    GOOGLE_CLIENT_SECRET: 'csec',
    FOOTBALL_API_KEY: 'k',
    RESEND_API_KEY: 'r',
    AE: { writeDataPoint } as unknown as AnalyticsEngineDataset,
  } as Env
  const ctx = {
    waitUntil() {},
    passThroughOnException() {},
    props: {},
  } as unknown as ExecutionContext

  const session = async (
    userId: string,
    email: string,
    amr: 'google' | 'google_onetap' | 'passkey' | null = 'google',
  ) =>
    signJwt(
      {
        sub: userId,
        email,
        jti: crypto.randomUUID(),
        ...(amr ? { amr } : {}),
      },
      SECRET,
      3600,
    )

  const call = async (
    path: string,
    {
      method = 'GET',
      token,
      origin = FRONT,
      body,
      cookie,
    }: {
      method?: string
      token?: string
      origin?: string | null
      body?: unknown
      cookie?: string
    } = {},
  ) => {
    const headers = new Headers({ 'CF-Connecting-IP': '192.0.2.1' })
    if (origin) headers.set('Origin', origin)
    if (token || cookie) {
      headers.set(
        'Cookie',
        [token ? `session=${token}` : '', cookie ?? ''].filter(Boolean).join('; '),
      )
    }
    if (method !== 'GET' && method !== 'HEAD' && method !== 'DELETE') {
      headers.set('Content-Type', 'application/json')
    }
    if (method === 'DELETE') headers.set('Content-Type', 'application/json')
    return worker.fetch(
      new Request(`${API}${path}`, {
        method,
        headers,
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
      env,
      ctx,
    )
  }

  const challengeCookieFrom = (res: Response, name: string) => {
    const cookies = res.headers.getSetCookie()
    const match = cookies
      .map((value) => new RegExp(`${name}=([^;]+)`).exec(value)?.[1])
      .find(Boolean)
    return match ? decodeURIComponent(match) : undefined
  }

  const registerPasskey = async (
    token: string,
    authn: Awaited<ReturnType<typeof createSoftAuthenticator>>,
  ) => {
    const optionsRes = await call('/auth/passkeys/register/options', { method: 'POST', token })
    expect(optionsRes.status).toBe(200)
    const options = (await optionsRes.json()) as { challenge: string }
    const challengeId = challengeCookieFrom(optionsRes, PASSKEY_REGISTER_COOKIE)
    const regBody = await authn.register({ challenge: options.challenge, origin: FRONT })
    const verifyRes = await call('/auth/passkeys/register/verify', {
      method: 'POST',
      token,
      body: regBody,
      cookie: `${PASSKEY_REGISTER_COOKIE}=${challengeId}`,
    })
    expect(verifyRes.status).toBe(200)
    return { options, challengeId, regBody }
  }

  return { sqlite, db, env, call, session, challengeCookieFrom, writeDataPoint, registerPasskey }
}

describe('passkeys API', () => {
  it('cadastra, lista, autentica e atualiza o counter', async () => {
    const { call, session, challengeCookieFrom, writeDataPoint, sqlite } = await fixture()
    const token = await session('user-1', 'one@example.com')
    const authn = await createSoftAuthenticator(RP_ID)

    const optionsRes = await call('/auth/passkeys/register/options', { method: 'POST', token })
    expect(optionsRes.status).toBe(200)
    expect(optionsRes.headers.get('Cache-Control')).toBe('no-store')
    const options = (await optionsRes.json()) as {
      challenge: string
      authenticatorSelection: { residentKey: string; userVerification: string }
      excludeCredentials: unknown[]
    }
    expect(options.authenticatorSelection).toMatchObject({
      residentKey: 'required',
      userVerification: 'required',
    })
    expect(options.excludeCredentials).toEqual([])
    const regChallengeId = challengeCookieFrom(optionsRes, PASSKEY_REGISTER_COOKIE)
    expect(regChallengeId).toBeTruthy()
    expect(regChallengeId).not.toBe(options.challenge)

    const regBody = await authn.register({ challenge: options.challenge, origin: FRONT })
    const verifyRes = await call('/auth/passkeys/register/verify', {
      method: 'POST',
      token,
      body: regBody,
      cookie: `${PASSKEY_REGISTER_COOKIE}=${regChallengeId}`,
    })
    expect(verifyRes.status).toBe(200)
    expect(await verifyRes.json()).toEqual({ ok: true })
    expect(writeDataPoint).toHaveBeenCalledWith(
      expect.objectContaining({ blobs: ['passkey_registered', expect.any(String)] }),
    )

    const listRes = await call('/auth/passkeys', { token })
    expect(listRes.status).toBe(200)
    const listed = (await listRes.json()) as {
      passkeys: { id: string; deviceType: string; backedUp: boolean; transports: string[] }[]
    }
    expect(listed.passkeys).toHaveLength(1)
    expect(listed.passkeys[0]).toMatchObject({
      id: authn.credentialId,
      deviceType: 'singleDevice',
      backedUp: false,
      transports: ['internal'],
    })
    expect(listed.passkeys[0]).not.toHaveProperty('publicKey')
    expect(listed.passkeys[0]).not.toHaveProperty('public_key')

    const before = sqlite
      .prepare('SELECT counter FROM passkeys WHERE credential_id = ?')
      .get(authn.credentialId) as { counter: number }
    expect(before.counter).toBe(0)

    const loginOptsRes = await call('/auth/passkeys/login/options', { method: 'POST', token: undefined })
    expect(loginOptsRes.status).toBe(200)
    const loginOpts = (await loginOptsRes.json()) as {
      challenge: string
      allowCredentials: unknown[]
      userVerification: string
    }
    expect(loginOpts.allowCredentials).toEqual([])
    expect(loginOpts.userVerification).toBe('required')
    const loginChallengeId = challengeCookieFrom(loginOptsRes, PASSKEY_LOGIN_COOKIE)

    const assertion = await authn.assert({
      challenge: loginOpts.challenge,
      origin: FRONT,
      userHandle: 'user-1',
    })
    const loginRes = await call('/auth/passkeys/login/verify', {
      method: 'POST',
      body: assertion,
      cookie: `${PASSKEY_LOGIN_COOKIE}=${loginChallengeId}`,
    })
    expect(loginRes.status).toBe(200)
    expect(await loginRes.json()).toEqual({ ok: true })
    const sessionCookie = loginRes.headers
      .getSetCookie()
      .find((value) => value.startsWith('session='))
    expect(sessionCookie).toContain('Max-Age=2592000')
    const sessionToken = sessionCookie?.match(/^session=([^;]+)/)?.[1]
    expect(await verifyJwt(sessionToken!, SECRET)).toMatchObject({
      sub: 'user-1',
      email: 'one@example.com',
      amr: 'passkey',
    })
    expect(writeDataPoint).toHaveBeenCalledWith(
      expect.objectContaining({
        blobs: ['login_success', expect.any(String), '', 'passkey'],
      }),
    )

    const after = sqlite
      .prepare('SELECT counter, last_used_at FROM passkeys WHERE credential_id = ?')
      .get(authn.credentialId) as { counter: number; last_used_at: string }
    expect(after.counter).toBeGreaterThan(before.counter)
    expect(after.last_used_at).toBeTruthy()
  })

  it('recusa Origin ausente nos POSTs de passkey', async () => {
    const { call, session } = await fixture()
    const token = await session('user-1', 'one@example.com')
    for (const path of [
      '/auth/passkeys/register/options',
      '/auth/passkeys/login/options',
    ]) {
      const res = await call(path, { method: 'POST', token, origin: null })
      expect(res.status).toBe(403)
      expect(await res.json()).toEqual({ error: 'Origem não autorizada' })
    }
  })

  it('não remove passkey de outro usuário', async () => {
    const { call, session, registerPasskey } = await fixture()
    const owner = await session('user-1', 'one@example.com')
    const other = await session('user-2', 'two@example.com')
    const authn = await createSoftAuthenticator(RP_ID)
    await registerPasskey(owner, authn)

    const del = await call(`/auth/passkeys/${authn.credentialId}`, {
      method: 'DELETE',
      token: other,
    })
    expect(del.status).toBe(404)
    expect(await del.json()).toEqual({ error: 'passkey_not_found' })

    const list = await call('/auth/passkeys', { token: owner })
    const body = (await list.json()) as { passkeys: unknown[] }
    expect(body.passkeys).toHaveLength(1)
  })

  it('login com conta apagada responde 401', async () => {
    const { call, session, challengeCookieFrom, sqlite, writeDataPoint, registerPasskey } =
      await fixture()
    const token = await session('user-1', 'one@example.com')
    const authn = await createSoftAuthenticator(RP_ID)
    await registerPasskey(token, authn)

    sqlite.exec("DELETE FROM users WHERE id = 'user-1'")
    expect(
      sqlite.prepare('SELECT COUNT(*) AS n FROM passkeys WHERE credential_id = ?').get(authn.credentialId),
    ).toEqual({ n: 0 })

    const loginOptsRes = await call('/auth/passkeys/login/options', { method: 'POST' })
    const loginOpts = (await loginOptsRes.json()) as { challenge: string }
    const assertion = await authn.assert({
      challenge: loginOpts.challenge,
      origin: FRONT,
      userHandle: 'user-1',
    })
    const loginRes = await call('/auth/passkeys/login/verify', {
      method: 'POST',
      body: assertion,
      cookie: `${PASSKEY_LOGIN_COOKIE}=${challengeCookieFrom(loginOptsRes, PASSKEY_LOGIN_COOKIE)}`,
    })
    expect(loginRes.status).toBe(401)
    expect(await loginRes.json()).toEqual({ error: 'passkey_invalid' })
    expect(loginRes.headers.getSetCookie().join(';')).not.toContain('session=')
    expect(writeDataPoint).toHaveBeenCalledWith(
      expect.objectContaining({
        blobs: ['login_failure', 'passkey_invalid', ''],
      }),
    )
  })

  it('respeita o teto de 10 passkeys por usuário', async () => {
    const { call, session, challengeCookieFrom } = await fixture()
    const token = await session('user-1', 'one@example.com')

    for (let i = 0; i < MAX_PASSKEYS_PER_USER; i++) {
      const authn = await createSoftAuthenticator(RP_ID)
      const optionsRes = await call('/auth/passkeys/register/options', { method: 'POST', token })
      const options = (await optionsRes.json()) as { challenge: string }
      const regBody = await authn.register({ challenge: options.challenge, origin: FRONT })
      const verifyRes = await call('/auth/passkeys/register/verify', {
        method: 'POST',
        token,
        body: regBody,
        cookie: `${PASSKEY_REGISTER_COOKIE}=${challengeCookieFrom(optionsRes, PASSKEY_REGISTER_COOKIE)}`,
      })
      expect(verifyRes.status).toBe(200)
    }

    const authn = await createSoftAuthenticator(RP_ID)
    const optionsRes = await call('/auth/passkeys/register/options', { method: 'POST', token })
    const options = (await optionsRes.json()) as { challenge: string }
    const regBody = await authn.register({ challenge: options.challenge, origin: FRONT })
    const verifyRes = await call('/auth/passkeys/register/verify', {
      method: 'POST',
      token,
      body: regBody,
      cookie: `${PASSKEY_REGISTER_COOKIE}=${challengeCookieFrom(optionsRes, PASSKEY_REGISTER_COOKIE)}`,
    })
    expect(verifyRes.status).toBe(409)
    expect(await verifyRes.json()).toEqual({ error: 'passkey_limit', max: 10 })
  })

  it('logout-all não apaga passkeys', async () => {
    const { call, session, sqlite, registerPasskey } = await fixture()
    const token = await session('user-1', 'one@example.com')
    const authn = await createSoftAuthenticator(RP_ID)
    await registerPasskey(token, authn)

    expect((await call('/auth/logout-all', { method: 'POST', token })).status).toBe(200)
    expect(
      sqlite.prepare('SELECT COUNT(*) AS n FROM passkeys WHERE user_id = ?').get('user-1'),
    ).toEqual({ n: 1 })
  })

  it('apaga a própria passkey', async () => {
    const { call, session, registerPasskey } = await fixture()
    const token = await session('user-1', 'one@example.com')
    const authn = await createSoftAuthenticator(RP_ID)
    await registerPasskey(token, authn)

    const del = await call(`/auth/passkeys/${authn.credentialId}`, { method: 'DELETE', token })
    expect(del.status).toBe(200)
    expect(await del.json()).toEqual({ ok: true })
    const list = await call('/auth/passkeys', { token })
    expect(((await list.json()) as { passkeys: unknown[] }).passkeys).toHaveLength(0)
  })

  it('reuso do mesmo cookie + resposta dá 401 na segunda vez', async () => {
    const { call, session, challengeCookieFrom, registerPasskey } = await fixture()
    const token = await session('user-1', 'one@example.com')
    const authn = await createSoftAuthenticator(RP_ID)
    await registerPasskey(token, authn)

    const loginOptsRes = await call('/auth/passkeys/login/options', { method: 'POST' })
    const loginOpts = (await loginOptsRes.json()) as { challenge: string }
    const challengeId = challengeCookieFrom(loginOptsRes, PASSKEY_LOGIN_COOKIE)
    const assertion = await authn.assert({
      challenge: loginOpts.challenge,
      origin: FRONT,
      userHandle: 'user-1',
      counter: 0,
    })

    const first = await call('/auth/passkeys/login/verify', {
      method: 'POST',
      body: assertion,
      cookie: `${PASSKEY_LOGIN_COOKIE}=${challengeId}`,
    })
    expect(first.status).toBe(200)

    const second = await call('/auth/passkeys/login/verify', {
      method: 'POST',
      body: assertion,
      cookie: `${PASSKEY_LOGIN_COOKIE}=${challengeId}`,
    })
    expect(second.status).toBe(401)
    expect(await second.json()).toEqual({ error: 'passkey_invalid' })
  })

  it('desafio vencido responde 401', async () => {
    const { call, session, challengeCookieFrom, sqlite, registerPasskey } = await fixture()
    const token = await session('user-1', 'one@example.com')
    const authn = await createSoftAuthenticator(RP_ID)
    await registerPasskey(token, authn)

    const loginOptsRes = await call('/auth/passkeys/login/options', { method: 'POST' })
    const loginOpts = (await loginOptsRes.json()) as { challenge: string }
    const challengeId = challengeCookieFrom(loginOptsRes, PASSKEY_LOGIN_COOKIE)!
    sqlite
      .prepare('UPDATE webauthn_challenges SET expires_at = ? WHERE id = ?')
      .run(Math.floor(Date.now() / 1000) - 1, challengeId)

    const assertion = await authn.assert({
      challenge: loginOpts.challenge,
      origin: FRONT,
      userHandle: 'user-1',
    })
    const loginRes = await call('/auth/passkeys/login/verify', {
      method: 'POST',
      body: assertion,
      cookie: `${PASSKEY_LOGIN_COOKIE}=${challengeId}`,
    })
    expect(loginRes.status).toBe(401)
    expect(await loginRes.json()).toEqual({ error: 'passkey_invalid' })
  })

  it('desafio de cadastro não serve no login', async () => {
    const { call, session, challengeCookieFrom, registerPasskey } = await fixture()
    const token = await session('user-1', 'one@example.com')
    const authn = await createSoftAuthenticator(RP_ID)
    await registerPasskey(token, authn)

    const regOptsRes = await call('/auth/passkeys/register/options', { method: 'POST', token })
    const regOpts = (await regOptsRes.json()) as { challenge: string }
    const regChallengeId = challengeCookieFrom(regOptsRes, PASSKEY_REGISTER_COOKIE)

    const assertion = await authn.assert({
      challenge: regOpts.challenge,
      origin: FRONT,
      userHandle: 'user-1',
    })
    const loginRes = await call('/auth/passkeys/login/verify', {
      method: 'POST',
      body: assertion,
      cookie: `${PASSKEY_LOGIN_COOKIE}=${regChallengeId}`,
    })
    expect(loginRes.status).toBe(401)
    expect(await loginRes.json()).toEqual({ error: 'passkey_invalid' })
  })

  it('duas verificações com contador 0 funcionam com desafios distintos', async () => {
    const { call, session, challengeCookieFrom, registerPasskey, sqlite } = await fixture()
    const token = await session('user-1', 'one@example.com')
    const authn = await createSoftAuthenticator(RP_ID)
    await registerPasskey(token, authn)

    for (let i = 0; i < 2; i++) {
      const loginOptsRes = await call('/auth/passkeys/login/options', { method: 'POST' })
      const loginOpts = (await loginOptsRes.json()) as { challenge: string }
      const assertion = await authn.assert({
        challenge: loginOpts.challenge,
        origin: FRONT,
        userHandle: 'user-1',
        counter: 0,
      })
      const loginRes = await call('/auth/passkeys/login/verify', {
        method: 'POST',
        body: assertion,
        cookie: `${PASSKEY_LOGIN_COOKIE}=${challengeCookieFrom(loginOptsRes, PASSKEY_LOGIN_COOKIE)}`,
      })
      expect(loginRes.status).toBe(200)
    }

    const row = sqlite
      .prepare('SELECT counter FROM passkeys WHERE credential_id = ?')
      .get(authn.credentialId) as { counter: number }
    expect(row.counter).toBe(0)
  })

  it('contador que regride dá 401', async () => {
    const { call, session, challengeCookieFrom, registerPasskey, sqlite } = await fixture()
    const token = await session('user-1', 'one@example.com')
    const authn = await createSoftAuthenticator(RP_ID)
    await registerPasskey(token, authn)

    const firstOpts = await call('/auth/passkeys/login/options', { method: 'POST' })
    const firstChallenge = (await firstOpts.json()) as { challenge: string }
    const firstAssert = await authn.assert({
      challenge: firstChallenge.challenge,
      origin: FRONT,
      userHandle: 'user-1',
    })
    expect(
      (
        await call('/auth/passkeys/login/verify', {
          method: 'POST',
          body: firstAssert,
          cookie: `${PASSKEY_LOGIN_COOKIE}=${challengeCookieFrom(firstOpts, PASSKEY_LOGIN_COOKIE)}`,
        })
      ).status,
    ).toBe(200)

    const stored = sqlite
      .prepare('SELECT counter FROM passkeys WHERE credential_id = ?')
      .get(authn.credentialId) as { counter: number }
    expect(stored.counter).toBeGreaterThan(0)

    const secondOpts = await call('/auth/passkeys/login/options', { method: 'POST' })
    const secondChallenge = (await secondOpts.json()) as { challenge: string }
    const regress = await authn.assert({
      challenge: secondChallenge.challenge,
      origin: FRONT,
      userHandle: 'user-1',
      counter: 0,
    })
    const loginRes = await call('/auth/passkeys/login/verify', {
      method: 'POST',
      body: regress,
      cookie: `${PASSKEY_LOGIN_COOKIE}=${challengeCookieFrom(secondOpts, PASSKEY_LOGIN_COOKIE)}`,
    })
    expect(loginRes.status).toBe(401)
    expect(await loginRes.json()).toEqual({ error: 'passkey_invalid' })
  })

  it('credencial apagada durante a verificação não gera sessão', async () => {
    const { call, session, challengeCookieFrom, registerPasskey, sqlite } = await fixture()
    const token = await session('user-1', 'one@example.com')
    const authn = await createSoftAuthenticator(RP_ID)
    await registerPasskey(token, authn)

    const loginOptsRes = await call('/auth/passkeys/login/options', { method: 'POST' })
    const loginOpts = (await loginOptsRes.json()) as { challenge: string }
    const assertion = await authn.assert({
      challenge: loginOpts.challenge,
      origin: FRONT,
      userHandle: 'user-1',
    })

    sqlite.prepare('DELETE FROM passkeys WHERE credential_id = ?').run(authn.credentialId)

    const loginRes = await call('/auth/passkeys/login/verify', {
      method: 'POST',
      body: assertion,
      cookie: `${PASSKEY_LOGIN_COOKIE}=${challengeCookieFrom(loginOptsRes, PASSKEY_LOGIN_COOKIE)}`,
    })
    expect(loginRes.status).toBe(401)
    expect(await loginRes.json()).toEqual({ error: 'passkey_invalid' })
    expect(loginRes.headers.getSetCookie().join(';')).not.toContain('session=')
  })

  async function loginRacingUpdate(race: (sqlite: DatabaseSync, credentialId: string) => void) {
    const { call, session, challengeCookieFrom, registerPasskey, sqlite, env } = await fixture()
    const token = await session('user-1', 'one@example.com')
    const authn = await createSoftAuthenticator(RP_ID)
    await registerPasskey(token, authn)
    const db = env.DB
    env.DB = {
      ...db,
      prepare(sql: string) {
        if (sql.includes('UPDATE passkeys')) race(sqlite, authn.credentialId)
        return db.prepare(sql)
      },
    } as D1Database

    const loginOptsRes = await call('/auth/passkeys/login/options', { method: 'POST' })
    const loginOpts = (await loginOptsRes.json()) as { challenge: string }
    const assertion = await authn.assert({
      challenge: loginOpts.challenge,
      origin: FRONT,
      userHandle: 'user-1',
    })
    return call('/auth/passkeys/login/verify', {
      method: 'POST',
      body: assertion,
      cookie: `${PASSKEY_LOGIN_COOKIE}=${challengeCookieFrom(loginOptsRes, PASSKEY_LOGIN_COOKIE)}`,
    })
  }

  it('credencial apagada entre a leitura e a gravação do contador não gera sessão', async () => {
    const res = await loginRacingUpdate((sqlite, id) => {
      sqlite.prepare('DELETE FROM passkeys WHERE credential_id = ?').run(id)
    })
    expect(res.status).toBe(401)
    expect(res.headers.getSetCookie().join(';')).not.toContain('session=')
  })

  it('credencial recadastrada com o mesmo id e outra chave no meio do login não gera sessão', async () => {
    const res = await loginRacingUpdate((sqlite, id) => {
      sqlite
        .prepare('UPDATE passkeys SET user_id = ?, public_key = ? WHERE credential_id = ?')
        .run('user-2', new Uint8Array([1, 2, 3]), id)
    })
    expect(res.status).toBe(401)
    expect(res.headers.getSetCookie().join(';')).not.toContain('session=')
  })

  it('contador avançado por outro login no meio da verificação não gera sessão', async () => {
    const res = await loginRacingUpdate((sqlite, id) => {
      sqlite.prepare('UPDATE passkeys SET counter = counter + 100 WHERE credential_id = ?').run(id)
    })
    expect(res.status).toBe(401)
    expect(res.headers.getSetCookie().join(';')).not.toContain('session=')
  })

  it('userHandle divergente dá 401', async () => {
    const { call, session, challengeCookieFrom, registerPasskey } = await fixture()
    const token = await session('user-1', 'one@example.com')
    const authn = await createSoftAuthenticator(RP_ID)
    await registerPasskey(token, authn)

    const loginOptsRes = await call('/auth/passkeys/login/options', { method: 'POST' })
    const loginOpts = (await loginOptsRes.json()) as { challenge: string }
    const assertion = await authn.assert({
      challenge: loginOpts.challenge,
      origin: FRONT,
      userHandle: 'user-2',
    })
    const loginRes = await call('/auth/passkeys/login/verify', {
      method: 'POST',
      body: assertion,
      cookie: `${PASSKEY_LOGIN_COOKIE}=${challengeCookieFrom(loginOptsRes, PASSKEY_LOGIN_COOKIE)}`,
    })
    expect(loginRes.status).toBe(401)
    expect(await loginRes.json()).toEqual({ error: 'passkey_invalid' })
  })

  it('userHandle ausente dá 401', async () => {
    const { call, session, challengeCookieFrom, registerPasskey } = await fixture()
    const token = await session('user-1', 'one@example.com')
    const authn = await createSoftAuthenticator(RP_ID)
    await registerPasskey(token, authn)

    const loginOptsRes = await call('/auth/passkeys/login/options', { method: 'POST' })
    const loginOpts = (await loginOptsRes.json()) as { challenge: string }
    const assertion = await authn.assert({
      challenge: loginOpts.challenge,
      origin: FRONT,
    })
    const loginRes = await call('/auth/passkeys/login/verify', {
      method: 'POST',
      body: assertion,
      cookie: `${PASSKEY_LOGIN_COOKIE}=${challengeCookieFrom(loginOptsRes, PASSKEY_LOGIN_COOKIE)}`,
    })
    expect(loginRes.status).toBe(401)
    expect(await loginRes.json()).toEqual({ error: 'passkey_invalid' })
  })

  it('sessão amr=passkey no cadastro dá 403', async () => {
    const { call, session } = await fixture()
    const token = await session('user-1', 'one@example.com', 'passkey')

    const optionsRes = await call('/auth/passkeys/register/options', { method: 'POST', token })
    expect(optionsRes.status).toBe(403)
    expect(await optionsRes.json()).toEqual({ error: 'passkey_reauth_required' })

    const authn = await createSoftAuthenticator(RP_ID)
    const verifyRes = await call('/auth/passkeys/register/verify', {
      method: 'POST',
      token,
      body: await authn.register({ challenge: 'x', origin: FRONT }),
      cookie: `${PASSKEY_REGISTER_COOKIE}=fake`,
    })
    expect(verifyRes.status).toBe(403)
    expect(await verifyRes.json()).toEqual({ error: 'passkey_reauth_required' })
  })

  it('sessão antiga sem amr ainda cadastra passkey', async () => {
    const { call, session, challengeCookieFrom } = await fixture()
    const token = await session('user-1', 'one@example.com', null)
    const authn = await createSoftAuthenticator(RP_ID)

    const optionsRes = await call('/auth/passkeys/register/options', { method: 'POST', token })
    expect(optionsRes.status).toBe(200)
    const options = (await optionsRes.json()) as { challenge: string }
    const verifyRes = await call('/auth/passkeys/register/verify', {
      method: 'POST',
      token,
      body: await authn.register({ challenge: options.challenge, origin: FRONT }),
      cookie: `${PASSKEY_REGISTER_COOKIE}=${challengeCookieFrom(optionsRes, PASSKEY_REGISTER_COOKIE)}`,
    })
    expect(verifyRes.status).toBe(200)
  })

  it('login sem UV dá 401', async () => {
    const { call, session, challengeCookieFrom, registerPasskey } = await fixture()
    const token = await session('user-1', 'one@example.com')
    const authn = await createSoftAuthenticator(RP_ID)
    await registerPasskey(token, authn)

    const loginOptsRes = await call('/auth/passkeys/login/options', { method: 'POST' })
    const loginOpts = (await loginOptsRes.json()) as { challenge: string }
    const assertion = await authn.assert({
      challenge: loginOpts.challenge,
      origin: FRONT,
      userHandle: 'user-1',
      userVerification: false,
    })
    const loginRes = await call('/auth/passkeys/login/verify', {
      method: 'POST',
      body: assertion,
      cookie: `${PASSKEY_LOGIN_COOKIE}=${challengeCookieFrom(loginOptsRes, PASSKEY_LOGIN_COOKIE)}`,
    })
    expect(loginRes.status).toBe(401)
    expect(await loginRes.json()).toEqual({ error: 'passkey_invalid' })
  })
})

describe('passkeys na homologação', () => {
  const HOMOLOG_FRONT = 'https://homolog.palpitae.com.br'
  const HOMOLOG_DOMAIN = 'Domain=.homolog.palpitae.com.br'
  const REGISTER = `homolog_${PASSKEY_REGISTER_COOKIE}`
  const LOGIN = `homolog_${PASSKEY_LOGIN_COOKIE}`

  async function homologFixture() {
    const setup = await fixture()
    Object.assign(setup.env, {
      BASE_URL: 'https://api.homolog.palpitae.com.br',
      FRONTEND_URL: HOMOLOG_FRONT,
      COOKIE_PREFIX: 'homolog_',
    })
    return setup
  }

  it('usa o RP da homologação e só cookies prefixados, no domínio dela', async () => {
    const { call, session, challengeCookieFrom } = await homologFixture()
    const token = await session('user-1', 'one@example.com')
    const authn = await createSoftAuthenticator('homolog.palpitae.com.br')

    const asProduction = await call('/auth/passkeys/register/options', {
      method: 'POST',
      token,
      origin: HOMOLOG_FRONT,
    })
    expect(asProduction.status).toBe(401)

    const optionsRes = await call('/auth/passkeys/register/options', {
      method: 'POST',
      origin: HOMOLOG_FRONT,
      cookie: `homolog_session=${token}`,
    })
    expect(optionsRes.status).toBe(200)
    const options = (await optionsRes.json()) as { challenge: string; rp: { id: string } }
    expect(options.rp.id).toBe('homolog.palpitae.com.br')
    const [registerCookie] = optionsRes.headers.getSetCookie()
    expect(registerCookie).toMatch(new RegExp(`^${REGISTER}=`))
    expect(registerCookie).toContain(HOMOLOG_DOMAIN)

    const verifyRes = await call('/auth/passkeys/register/verify', {
      method: 'POST',
      origin: HOMOLOG_FRONT,
      body: await authn.register({ challenge: options.challenge, origin: HOMOLOG_FRONT }),
      cookie: `homolog_session=${token}; ${REGISTER}=${challengeCookieFrom(optionsRes, REGISTER)}`,
    })
    expect(verifyRes.status).toBe(200)

    const loginOptsRes = await call('/auth/passkeys/login/options', {
      method: 'POST',
      origin: HOMOLOG_FRONT,
    })
    const loginOpts = (await loginOptsRes.json()) as { challenge: string; rpId: string }
    expect(loginOpts.rpId).toBe('homolog.palpitae.com.br')
    const [loginCookie] = loginOptsRes.headers.getSetCookie()
    expect(loginCookie).toMatch(new RegExp(`^${LOGIN}=`))
    expect(loginCookie).toContain(HOMOLOG_DOMAIN)
    const challengeId = challengeCookieFrom(loginOptsRes, LOGIN)
    const assertion = await authn.assert({
      challenge: loginOpts.challenge,
      origin: HOMOLOG_FRONT,
      userHandle: 'user-1',
    })

    const withProductionCookie = await call('/auth/passkeys/login/verify', {
      method: 'POST',
      origin: HOMOLOG_FRONT,
      body: assertion,
      cookie: `${PASSKEY_LOGIN_COOKIE}=${challengeId}`,
    })
    expect(withProductionCookie.status).toBe(401)

    const loginRes = await call('/auth/passkeys/login/verify', {
      method: 'POST',
      origin: HOMOLOG_FRONT,
      body: assertion,
      cookie: `${LOGIN}=${challengeId}`,
    })
    expect(loginRes.status).toBe(200)
    const setCookies = loginRes.headers.getSetCookie()
    expect(setCookies.some((value) => value.startsWith('session='))).toBe(false)
    const sessionCookie = setCookies.find((value) => value.startsWith('homolog_session='))
    expect(sessionCookie).toContain(HOMOLOG_DOMAIN)
    expect(setCookies).toContainEqual(expect.stringMatching(new RegExp(`^${LOGIN}=; Max-Age=0`)))
  })
})
