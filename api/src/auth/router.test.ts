import { describe, expect, it, vi, beforeEach } from 'vitest'
import app from '../index'
import type { AppContext } from '../types'
import { signJwt, verifyJwt } from './jwt'
import * as googleAuth from './google'
import { activeSessionRow, isSessionQuery } from '../testing/session'

const JWT_SECRET = 'test-secret-auth-router'

vi.mock('./google', async (importOriginal) => {
  const mod = await importOriginal<typeof import('./google')>()
  return {
    ...mod,
    exchangeCode: vi.fn(),
    verifyGoogleIdToken: vi.fn(),
    upsertUser: vi.fn(),
  }
})

function fakeEnv(email: string): AppContext['Bindings'] {
  return {
    JWT_SECRET,
    GOOGLE_CLIENT_ID: 'cid',
    GOOGLE_CLIENT_SECRET: 'csec',
    BASE_URL: 'http://localhost:8787',
    FRONTEND_URL: 'http://localhost:5173',
    FOOTBALL_API_KEY: 'test-api-key',
    RESEND_API_KEY: 'test-resend-key',
    DB: {
      async batch(statements: { all: () => Promise<unknown> }[]) {
        return Promise.all(statements.map((statement) => statement.all()))
      },
      prepare(sql: string) {
        return {
          bind() {
            return {
              async run() {
                return { success: true }
              },
              // O limitador mede as linhas lidas e troca o `first` por `all`.
              async all() {
                const row = await this.first()
                return { results: row ? [row] : [] }
              },
              async first() {
                if (sql.includes('INSERT INTO request_limits')) return { hits: 1 }
                if (isSessionQuery(sql)) return activeSessionRow(email)
                if (sql.includes('FROM users u LEFT JOIN profiles')) {
                  return {
                    id: 'user-1',
                    email,
                    nickname: null,
                    avatar_url: null,
                  }
                }
                return null
              },
            }
          },
        }
      },
    } as unknown as D1Database,
    AE: {
      writeDataPoint() {},
    } as unknown as AnalyticsEngineDataset,
  }
}

const executionCtx = {
  waitUntil: vi.fn(),
  passThroughOnException: vi.fn(),
  props: {},
} as unknown as ExecutionContext

async function requestWithCookie(email: string) {
  const token = await signJwt({ sub: 'user-1', email }, JWT_SECRET, 3600)
  const headers = new Headers({ Cookie: `session=${token}` })
  return app.fetch(
    new Request('http://localhost/auth/me', { headers }),
    fakeEnv(email),
    executionCtx,
  )
}

describe('auth router', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe('/google/one-tap', () => {
    const path = 'http://localhost/auth/google/one-tap'
    const email = 'user@example.com'

    function submit({ origin, nonce }: { origin?: string; nonce?: string }) {
      const env = fakeEnv(email)
      const writeDataPoint = vi.spyOn(env.AE!, 'writeDataPoint')
      const headers = new Headers({ 'Content-Type': 'application/json' })
      if (origin) headers.set('Origin', origin)
      if (nonce) headers.set('Cookie', `onetap_nonce=${nonce}`)
      const response = app.fetch(
        new Request(path, {
          method: 'POST',
          headers,
          body: JSON.stringify({ credential: 'id-token', origem: 'convite' }),
        }),
        env,
      )
      return { response, writeDataPoint }
    }

    const frontend = 'http://localhost:5173'

    beforeEach(() => {
      vi.mocked(googleAuth.verifyGoogleIdToken).mockResolvedValue({
        sub: 'google-id',
        email,
        email_verified: true,
        name: 'User',
        picture: 'pic.jpg',
      })
      vi.mocked(googleAuth.upsertUser).mockResolvedValue({ id: 'user-1', email, isNew: false })
    })

    it('devolve clientId e nonce de uso temporário sem cache', async () => {
      const env = {
        ...fakeEnv(email),
        BASE_URL: 'https://api.example.com',
        FRONTEND_URL: 'https://example.com',
      }
      const res = await app.fetch(new Request(path), env)
      expect(res.status).toBe(200)
      expect(res.headers.get('Cache-Control')).toBe('no-store')
      const { clientId, nonce } = (await res.json()) as { clientId: string; nonce: string }
      expect(clientId).toBe('cid')
      expect(nonce).toMatch(/^\S+$/)
      const cookie = res.headers.get('Set-Cookie')
      expect(cookie).toContain(`onetap_nonce=${nonce};`)
      for (const option of [
        'Max-Age=300',
        'HttpOnly',
        'Secure',
        'SameSite=Lax',
        'Domain=.example.com',
        'Path=/',
      ]) {
        expect(cookie).toContain(option)
      }
      const next = await app.fetch(new Request(path), env)
      expect(await next.json()).not.toEqual({ clientId, nonce })
    })

    it.each([
      { label: 'ausente', origin: undefined },
      { label: 'de outro site', origin: 'https://example.com' },
      { label: 'da própria API', origin: 'http://localhost:8787' },
    ])('recusa Origin $label antes de validar a credencial', async ({ origin }) => {
      const res = await submit({ origin, nonce: 'nonce' }).response
      expect(res.status).toBe(403)
      expect(googleAuth.verifyGoogleIdToken).not.toHaveBeenCalled()
    })

    it.each(['ausente', 'inválido'])('recusa nonce ou token %s', async (reason) => {
      const nonce = reason === 'ausente' ? undefined : 'nonce'
      if (nonce) {
        vi.mocked(googleAuth.verifyGoogleIdToken).mockRejectedValueOnce(new Error('Invalid token'))
      }
      const { response, writeDataPoint } = submit({ origin: frontend, nonce })
      const res = await response
      expect(res.status).toBe(401)
      expect(await res.json()).toEqual({ error: 'onetap_invalid' })
      if (nonce) {
        expect(googleAuth.verifyGoogleIdToken).toHaveBeenCalledWith('id-token', 'cid', nonce)
      } else {
        expect(googleAuth.verifyGoogleIdToken).not.toHaveBeenCalled()
      }
      expect(res.headers.get('Set-Cookie')).toContain('onetap_nonce=; Max-Age=0')
      expect(googleAuth.upsertUser).not.toHaveBeenCalled()
      expect(writeDataPoint).toHaveBeenCalledWith(
        expect.objectContaining({
          blobs: ['login_failure', 'onetap_invalid', ''],
        }),
      )
    })

    it('valida o corpo JSON', async () => {
      const res = await app.fetch(
        new Request(path, {
          method: 'POST',
          headers: { Origin: frontend, 'Content-Type': 'application/json' },
          body: JSON.stringify({ credential: '' }),
        }),
        fakeEnv(email),
      )
      expect(res.status).toBe(400)
      expect(googleAuth.verifyGoogleIdToken).not.toHaveBeenCalled()
    })

    it('registra a criação e o login da conta nova com a origem e o método', async () => {
      vi.mocked(googleAuth.upsertUser).mockResolvedValueOnce({ id: 'user-1', email, isNew: true })
      const { response, writeDataPoint } = submit({ origin: frontend, nonce: 'nonce' })
      const res = await response
      expect(res.status).toBe(200)
      expect(await res.json()).toEqual({ ok: true })
      expect(googleAuth.upsertUser).toHaveBeenCalledWith(expect.anything(), {
        provider: 'google',
        providerId: 'google-id',
        email,
        name: 'User',
        avatarUrl: 'pic.jpg',
      })
      expect(writeDataPoint).toHaveBeenCalledWith(
        expect.objectContaining({
          blobs: ['account_created', 'convite', '', 'google_onetap', ''],
        }),
      )
      expect(writeDataPoint).toHaveBeenCalledWith(
        expect.objectContaining({
          blobs: ['login_success', expect.any(String), '', 'google_onetap'],
        }),
      )
    })

    it('registra conflito de e-mail sem criar sessão', async () => {
      vi.mocked(googleAuth.upsertUser).mockRejectedValueOnce(new googleAuth.EmailConflictError())
      const { response, writeDataPoint } = submit({ origin: frontend, nonce: 'nonce' })
      const res = await response
      expect(res.status).toBe(409)
      expect(await res.json()).toEqual({ error: 'email_conflict' })
      expect(res.headers.get('Set-Cookie')).not.toContain('session=')
      expect(writeDataPoint).toHaveBeenCalledWith(
        expect.objectContaining({
          blobs: ['login_failure', 'email_conflict', ''],
        }),
      )
    })

    it('apaga o nonce e grava um cookie de sessão válido para a conta existente', async () => {
      const { response, writeDataPoint } = submit({ origin: frontend, nonce: 'nonce' })
      const res = await response
      expect(res.status).toBe(200)
      const cookies = res.headers.getSetCookie()
      expect(cookies).toContainEqual(expect.stringContaining('onetap_nonce=; Max-Age=0'))
      const session = cookies.find((cookie) => cookie.startsWith('session='))
      expect(session).toContain('Max-Age=2592000')
      const token = session?.match(/^session=([^;]+)/)?.[1]
      expect(await verifyJwt(token!, JWT_SECRET)).toMatchObject({ sub: 'user-1', email })
      expect(writeDataPoint).not.toHaveBeenCalledWith(
        expect.objectContaining({
          indexes: ['account_created'],
        }),
      )
    })
  })

  describe('GET /google', () => {
    it('stores valid relative redirect queries', async () => {
      const res = await app.fetch(
        new Request('http://localhost/auth/google?redirect=?foo=bar'),
        fakeEnv('test@example.com'),
      )
      expect(res.status).toBe(302)
      const cookies = res.headers.get('Set-Cookie') || ''
      expect(cookies).toContain(`oauth_redirect=${encodeURIComponent('/?foo=bar')};`)
    })

    it('stores valid path redirects', async () => {
      const res = await app.fetch(
        new Request('http://localhost/auth/google?redirect=/group/123'),
        fakeEnv('test@example.com'),
      )
      expect(res.status).toBe(302)
      const cookies = res.headers.get('Set-Cookie') || ''
      expect(cookies).toContain(`oauth_redirect=${encodeURIComponent('/group/123')};`)
    })

    it('blocks absolute URL redirects', async () => {
      const res = await app.fetch(
        new Request('http://localhost/auth/google?redirect=https://evil.com'),
        fakeEnv('test@example.com'),
      )
      expect(res.status).toBe(302)
      // Grava vazio para a tentativa não herdar o destino de uma anterior.
      const redirectCookie = res.headers.getSetCookie().find((c) => c.startsWith('oauth_redirect='))
      expect(redirectCookie).toMatch(/^oauth_redirect=;/)
    })

    it('blocks protocol-relative URL redirects', async () => {
      const res = await app.fetch(
        new Request('http://localhost/auth/google?redirect=//evil.com'),
        fakeEnv('test@example.com'),
      )
      expect(res.status).toBe(302)
      // Grava vazio para a tentativa não herdar o destino de uma anterior.
      const redirectCookie = res.headers.getSetCookie().find((c) => c.startsWith('oauth_redirect='))
      expect(redirectCookie).toMatch(/^oauth_redirect=;/)
    })

    it('blocks backslash absolute redirects', async () => {
      const res = await app.fetch(
        new Request('http://localhost/auth/google?redirect=\\\\evil.com'),
        fakeEnv('test@example.com'),
      )
      expect(res.status).toBe(302)
      // Grava vazio para a tentativa não herdar o destino de uma anterior.
      const redirectCookie = res.headers.getSetCookie().find((c) => c.startsWith('oauth_redirect='))
      expect(redirectCookie).toMatch(/^oauth_redirect=;/)
    })
  })

  it('returns create_group true for any authenticated user', async () => {
    const res = await requestWithCookie('user@example.com')
    expect(res.status).toBe(200)
    const body = (await res.json()) as {
      user: { email: string; feature_flags: { create_group: boolean } }
    }
    expect(body.user.email).toBe('user@example.com')
    expect(body.user.feature_flags.create_group).toBe(true)
  })

  it('handles logout by clearing the session cookie', async () => {
    const res = await app.fetch(
      new Request('http://localhost/auth/logout', { method: 'POST' }),
      fakeEnv('user@example.com'),
    )
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body).toEqual({ ok: true })
    const setCookie = res.headers.get('Set-Cookie')
    expect(setCookie).toContain('session=')
    expect(setCookie).toContain('Max-Age=0')
  })

  it('initiates google oauth flow and redirects', async () => {
    const res = await app.fetch(
      new Request('http://localhost/auth/google'),
      fakeEnv('user@example.com'),
    )
    expect(res.status).toBe(302)
    const location = res.headers.get('Location')
    expect(location).toContain('https://accounts.google.com/o/oauth2/v2/auth')
    expect(location).toContain('client_id=cid')

    const setCookies = res.headers.getSetCookie()
    expect(setCookies.some((c) => c.startsWith('oauth_state='))).toBe(true)
    expect(setCookies.some((c) => c.startsWith('oauth_nonce='))).toBe(true)
    expect(setCookies.some((c) => c.startsWith('oauth_verifier='))).toBe(true)
  })

  it('initiates google oauth flow with redirect cookie if provided', async () => {
    const res = await app.fetch(
      new Request('http://localhost/auth/google?redirect=?group=123'),
      fakeEnv('user@example.com'),
    )
    expect(res.status).toBe(302)
    const setCookies = res.headers.getSetCookie()
    expect(setCookies.some((c) => c.startsWith('oauth_redirect='))).toBe(true)
  })

  it('callback redirects with error if error query param is present', async () => {
    const res = await app.fetch(
      new Request('http://localhost/auth/callback?error=access_denied'),
      fakeEnv('user@example.com'),
    )
    expect(res.status).toBe(302)
    const location = res.headers.get('Location')
    expect(location).toBe('http://localhost:5173?auth_error=access_denied')
  })

  it('callback redirects with other error if unknown error query param is present', async () => {
    const res = await app.fetch(
      new Request('http://localhost/auth/callback?error=unknown_error'),
      fakeEnv('user@example.com'),
    )
    expect(res.status).toBe(302)
    const location = res.headers.get('Location')
    expect(location).toBe('http://localhost:5173?auth_error=other')
  })

  it('callback redirects with session_expired if cookies are missing', async () => {
    const res = await app.fetch(
      new Request('http://localhost/auth/callback?state=abc&code=123'),
      fakeEnv('user@example.com'),
    )
    expect(res.status).toBe(302)
    const location = res.headers.get('Location')
    expect(location).toBe('http://localhost:5173?auth_error=session_expired')
  })

  it('callback redirects with state_mismatch if state does not match cookie', async () => {
    const headers = new Headers({
      Cookie: 'oauth_state=def; oauth_nonce=nonce; oauth_verifier=verifier',
    })
    const res = await app.fetch(
      new Request('http://localhost/auth/callback?state=abc&code=123', { headers }),
      fakeEnv('user@example.com'),
    )
    expect(res.status).toBe(302)
    const location = res.headers.get('Location')
    expect(location).toBe('http://localhost:5173?auth_error=state_mismatch')
  })

  it('callback works properly with valid parameters', async () => {
    vi.mocked(googleAuth.exchangeCode).mockResolvedValue({
      id_token: 'id_token_123',
      access_token: 'access_token_123',
    })
    vi.mocked(googleAuth.verifyGoogleIdToken).mockResolvedValue({
      sub: 'google_id',
      email: 'user@example.com',
      email_verified: true,
      name: 'User',
      picture: 'pic.jpg',
    })
    vi.mocked(googleAuth.upsertUser).mockResolvedValue({
      id: 'user-1',
      email: 'user@example.com',
      isNew: false,
    })

    const headers = new Headers({
      Cookie:
        'oauth_state=abc; oauth_nonce=nonce; oauth_verifier=verifier; oauth_redirect=?group=123',
    })
    const res = await app.fetch(
      new Request('http://localhost/auth/callback?state=abc&code=123', { headers }),
      fakeEnv('user@example.com'),
    )
    expect(res.status).toBe(302)
    const location = res.headers.get('Location')
    expect(location).toBe('http://localhost:5173/?group=123')

    const setCookies = res.headers.getSetCookie()
    expect(setCookies.some((c) => c.startsWith('session='))).toBe(true)
    const sessionCookie = setCookies.find((c) => c.startsWith('session='))
    expect(sessionCookie).toBeDefined()
    expect(sessionCookie).toContain(`Max-Age=${30 * 24 * 60 * 60}`)

    const tokenMatch = sessionCookie?.match(/^session=([^;]+)/)
    expect(tokenMatch).not.toBeNull()
    const payload = await verifyJwt(tokenMatch![1], JWT_SECRET)
    expect(payload.exp - payload.iat).toBe(30 * 24 * 60 * 60)

    expect(googleAuth.exchangeCode).toHaveBeenCalledWith({
      code: '123',
      codeVerifier: 'verifier',
      clientId: 'cid',
      clientSecret: 'csec',
      redirectUri: 'http://localhost:8787/auth/callback',
    })
    expect(googleAuth.verifyGoogleIdToken).toHaveBeenCalledWith('id_token_123', 'cid', 'nonce')
    expect(googleAuth.upsertUser).toHaveBeenCalled()
  })

  it('callback redirects with static error code if exchangeCode throws and logs to console', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.mocked(googleAuth.exchangeCode).mockRejectedValue(new Error('Auth error'))

    const headers = new Headers({
      Cookie: 'oauth_state=abc; oauth_nonce=nonce; oauth_verifier=verifier',
    })
    const res = await app.fetch(
      new Request('http://localhost/auth/callback?state=abc&code=123', { headers }),
      fakeEnv('user@example.com'),
    )
    expect(res.status).toBe(302)
    const location = res.headers.get('Location')
    expect(location).toBe('http://localhost:5173?auth_error=exchange_failed')
    expect(consoleError).toHaveBeenCalled()
    consoleError.mockRestore()
  })

  it('callback unhandled error is caught and redirects with static error code', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.mocked(googleAuth.exchangeCode).mockRejectedValue('unhandled error')

    const headers = new Headers({
      Cookie: 'oauth_state=abc; oauth_nonce=nonce; oauth_verifier=verifier',
    })
    const res = await app.fetch(
      new Request('http://localhost/auth/callback?state=abc&code=123', { headers }),
      fakeEnv('user@example.com'),
    )
    expect(res.status).toBe(302)
    const location = res.headers.get('Location')
    expect(location).toBe('http://localhost:5173?auth_error=exchange_failed')
    expect(consoleError).toHaveBeenCalled()
    consoleError.mockRestore()
  })

  it('callback works properly with valid parameters and missing redirect cookie', async () => {
    vi.mocked(googleAuth.exchangeCode).mockResolvedValue({
      id_token: 'id_token_123',
      access_token: 'access_token_123',
    })
    vi.mocked(googleAuth.verifyGoogleIdToken).mockResolvedValue({
      sub: 'google_id',
      email: 'user@example.com',
      email_verified: true,
      name: 'User',
      picture: 'pic.jpg',
    })
    vi.mocked(googleAuth.upsertUser).mockResolvedValue({
      id: 'user-1',
      email: 'user@example.com',
      isNew: false,
    })

    const headers = new Headers({
      Cookie: 'oauth_state=abc; oauth_nonce=nonce; oauth_verifier=verifier',
    })
    const res = await app.fetch(
      new Request('http://localhost/auth/callback?state=abc&code=123', { headers }),
      fakeEnv('user@example.com'),
    )
    expect(res.status).toBe(302)
    const location = res.headers.get('Location')
    expect(location).toBe('http://localhost:5173')
  })

  it('callback treats a bare storedRedirect value as a relative path', async () => {
    vi.mocked(googleAuth.exchangeCode).mockResolvedValue({
      id_token: 'id_token_123',
      access_token: 'access_token_123',
    })
    vi.mocked(googleAuth.verifyGoogleIdToken).mockResolvedValue({
      sub: 'google_id',
      email: 'user@example.com',
      email_verified: true,
      name: 'User',
      picture: 'pic.jpg',
    })
    vi.mocked(googleAuth.upsertUser).mockResolvedValue({
      id: 'user-1',
      email: 'user@example.com',
      isNew: false,
    })

    const headers = new Headers({
      Cookie: 'oauth_state=abc; oauth_nonce=nonce; oauth_verifier=verifier; oauth_redirect=invalid',
    })
    const res = await app.fetch(
      new Request('http://localhost/auth/callback?state=abc&code=123', { headers }),
      fakeEnv('user@example.com'),
    )
    expect(res.status).toBe(302)
    const location = res.headers.get('Location')
    expect(location).toBe('http://localhost:5173/invalid')
  })

  it('treats a session of a missing user as signed out on the me endpoint', async () => {
    function fakeEnvNotFound(): AppContext['Bindings'] {
      return {
        ...fakeEnv(''),
        DB: {
          async batch(statements: { all: () => Promise<unknown> }[]) {
            return Promise.all(statements.map((statement) => statement.all()))
          },
          prepare(sql: string) {
            return {
              bind() {
                return {
                  async run() {
                    return { success: true }
                  },
                  async all() {
                    return {
                      results: sql.includes('INSERT INTO request_limits') ? [{ hits: 1 }] : [],
                    }
                  },
                  async first() {
                    if (sql.includes('INSERT INTO request_limits')) return { hits: 1 }
                    return null
                  },
                }
              },
            }
          },
        } as unknown as D1Database,
      }
    }

    const token = await signJwt({ sub: 'user-1', email: 'user@example.com' }, JWT_SECRET, 3600)
    const headers = new Headers({ Cookie: `session=${token}` })
    const res = await app.fetch(
      new Request('http://localhost/auth/me', { headers }),
      fakeEnvNotFound(),
    )
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body).toEqual({ authenticated: false })
  })

  it('returns 200 with authenticated: false from me endpoint when there is no session cookie', async () => {
    const res = await app.fetch(
      new Request('http://localhost/auth/me'),
      fakeEnv('user@example.com'),
    )
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body).toEqual({ authenticated: false })
  })

  it('returns 200 with authenticated: false from me endpoint for an invalid session token', async () => {
    const headers = new Headers({ Cookie: 'session=not-a-valid-jwt' })
    const res = await app.fetch(
      new Request('http://localhost/auth/me', { headers }),
      fakeEnv('user@example.com'),
    )
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body).toEqual({ authenticated: false })
  })

  it('cookieDomain function tests through cookieOptions', async () => {
    const res = await app.fetch(
      new Request('http://localhost/auth/google'),
      fakeEnv('user@example.com'),
    )
    const setCookies = res.headers.getSetCookie()
    expect(setCookies.some((c) => c.includes('Secure'))).toBe(false)
    expect(setCookies.some((c) => c.includes('Domain='))).toBe(false)
  })

  it('cookieDomain function tests through cookieOptions with https', async () => {
    const httpsEnv = { ...fakeEnv('user@example.com'), BASE_URL: 'https://api.palpitae.com.br' }
    const res = await app.fetch(new Request('https://api.palpitae.com.br/auth/google'), httpsEnv)
    const setCookies = res.headers.getSetCookie()
    expect(setCookies.some((c) => c.includes('Secure'))).toBe(true)
    expect(setCookies.some((c) => c.includes('Domain=.palpitae.com.br'))).toBe(true)
  })

  it('cookieDomain function tests without dot in hostname', async () => {
    const localhostEnv = { ...fakeEnv('user@example.com'), BASE_URL: 'https://localhost:8787' }
    const res = await app.fetch(new Request('https://localhost:8787/auth/google'), localhostEnv)
    const setCookies = res.headers.getSetCookie()
    expect(setCookies.some((c) => c.includes('Secure'))).toBe(true)
    expect(setCookies.some((c) => c.includes('Domain='))).toBe(false)
  })

  it('cookieDomain function tests with only two parts in hostname', async () => {
    const exampleEnv = { ...fakeEnv('user@example.com'), BASE_URL: 'https://example.com' }
    const res = await app.fetch(new Request('https://example.com/auth/google'), exampleEnv)
    const setCookies = res.headers.getSetCookie()
    expect(setCookies.some((c) => c.includes('Secure'))).toBe(true)
    expect(setCookies.some((c) => c.includes('Domain='))).toBe(false)
  })

  describe('homologação: COOKIE_PREFIX e host aninhado', () => {
    const homologEnv = () => ({
      ...fakeEnv('user@example.com'),
      BASE_URL: 'https://api.homolog.palpitae.com.br',
      COOKIE_PREFIX: 'homolog_',
    })

    it('grava os cookies do OAuth com o prefixo, no domínio da homologação', async () => {
      const res = await app.fetch(
        new Request('https://api.homolog.palpitae.com.br/auth/google'),
        homologEnv(),
      )
      const setCookies = res.headers.getSetCookie()
      expect(setCookies.length).toBeGreaterThan(0)
      for (const cookie of setCookies) {
        expect(cookie).toMatch(/^homolog_oauth_/)
        expect(cookie).toContain('Domain=.homolog.palpitae.com.br')
      }
      const location = new URL(res.headers.get('Location')!)
      expect(location.searchParams.get('redirect_uri')).toBe(
        'https://api.homolog.palpitae.com.br/auth/callback',
      )
    })

    it('ignora o cookie de sessão da produção e lê o prefixado', async () => {
      const token = await signJwt({ sub: 'user-1', email: 'user@example.com' }, JWT_SECRET, 3600)
      const asProduction = await app.fetch(
        new Request('https://api.homolog.palpitae.com.br/auth/me', {
          headers: { Cookie: `session=${token}` },
        }),
        homologEnv(),
      )
      expect(await asProduction.json()).toEqual({ authenticated: false })

      const asHomolog = await app.fetch(
        new Request('https://api.homolog.palpitae.com.br/auth/me', {
          headers: { Cookie: `session=outro; homolog_session=${token}` },
        }),
        homologEnv(),
        executionCtx,
      )
      expect(await asHomolog.json()).toMatchObject({ user: { id: 'user-1' } })
    })

    it('grava o nonce do One Tap com o prefixo e ignora o da produção', async () => {
      const path = 'https://api.homolog.palpitae.com.br/auth/google/one-tap'
      const issued = await app.fetch(new Request(path), homologEnv())
      const [nonceCookie] = issued.headers.getSetCookie()
      expect(nonceCookie).toMatch(/^homolog_onetap_nonce=/)
      expect(nonceCookie).toContain('Domain=.homolog.palpitae.com.br')

      vi.mocked(googleAuth.verifyGoogleIdToken).mockResolvedValue({
        sub: 'google-id',
        email: 'user@example.com',
        email_verified: true,
        name: 'User',
        picture: 'pic.jpg',
      })
      vi.mocked(googleAuth.upsertUser).mockResolvedValue({
        id: 'user-1',
        email: 'user@example.com',
        isNew: false,
      })
      const submit = (cookie: string) =>
        app.fetch(
          new Request(path, {
            method: 'POST',
            headers: {
              Origin: 'http://localhost:5173',
              'Content-Type': 'application/json',
              Cookie: cookie,
            },
            body: JSON.stringify({ credential: 'id-token' }),
          }),
          homologEnv(),
        )

      const withProductionNonce = await submit('onetap_nonce=nonce')
      expect(withProductionNonce.status).toBe(401)
      expect(googleAuth.verifyGoogleIdToken).not.toHaveBeenCalled()

      const res = await submit('homolog_onetap_nonce=nonce')
      expect(res.status).toBe(200)
      expect(googleAuth.verifyGoogleIdToken).toHaveBeenCalledWith('id-token', 'cid', 'nonce')
      const setCookies = res.headers.getSetCookie()
      expect(setCookies).toContainEqual(expect.stringMatching(/^homolog_onetap_nonce=; Max-Age=0/))
      expect(setCookies.some((c) => c.startsWith('session='))).toBe(false)
      const session = setCookies.find((c) => c.startsWith('homolog_session='))
      expect(session).toContain('Domain=.homolog.palpitae.com.br')
      expect(session).toContain('HttpOnly')
      expect(setCookies.find((c) => c.startsWith('homolog_has_session='))).toEqual(
        session
          ?.replace(/^homolog_session=[^;]+/, 'homolog_has_session=1')
          .replace('; HttpOnly', ''),
      )
    })

    it('COOKIE_DOMAIN fixa o domínio quando o host da API não é aninhado', async () => {
      const env = {
        ...homologEnv(),
        BASE_URL: 'https://api-homolog.palpitae.com.br',
        COOKIE_DOMAIN: '.homolog.palpitae.com.br',
      }
      const res = await app.fetch(
        new Request('https://api-homolog.palpitae.com.br/auth/logout', { method: 'POST' }),
        env,
      )
      const session = res.headers.getSetCookie().find((c) => c.startsWith('homolog_session='))
      expect(session).toContain('Domain=.homolog.palpitae.com.br')
    })
  })

  it('logout clears session cookie with domain in production HTTPS', async () => {
    const httpsEnv = { ...fakeEnv('user@example.com'), BASE_URL: 'https://api.palpitae.com.br' }
    const res = await app.fetch(
      new Request('https://api.palpitae.com.br/auth/logout', { method: 'POST' }),
      httpsEnv,
    )
    expect(res.status).toBe(200)
    const setCookies = res.headers.getSetCookie()
    const sessionCookie = setCookies.find((c) => c.startsWith('session='))
    expect(setCookies).toContainEqual(
      expect.stringMatching(/^has_session=; Max-Age=0; Domain=.palpitae.com.br/),
    )
    expect(sessionCookie).toBeDefined()
    expect(sessionCookie).toContain('Domain=.palpitae.com.br')
  })

  it('logout clears session cookie without domain in localhost HTTP', async () => {
    const res = await app.fetch(
      new Request('http://localhost:8787/auth/logout', { method: 'POST' }),
      fakeEnv('user@example.com'),
    )
    expect(res.status).toBe(200)
    const setCookies = res.headers.getSetCookie()
    const sessionCookie = setCookies.find((c) => c.startsWith('session='))
    expect(sessionCookie).toBeDefined()
    expect(sessionCookie).not.toContain('Domain=')
  })
})
