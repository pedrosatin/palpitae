import { Hono, type Context } from 'hono'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import * as v from 'valibot'
import { validateJson } from '../http/validateJson'
import {
  buildAuthUrl,
  EmailConflictError,
  exchangeCode,
  generateNonce,
  generatePkce,
  generateState,
  upsertUser,
  verifyGoogleIdToken,
  type GoogleUserInfo,
} from './google'
import { getFeatureFlags } from './permissions'
import { signJwt } from './jwt'
import { requireAuth, resolveSession } from './middleware'
import {
  buildLoginOptions,
  buildRegistrationOptions,
  consumeWebAuthnChallenge,
  deletePasskeyForUser,
  listPasskeysForUser,
  MAX_PASSKEYS_PER_USER,
  PASSKEY_CHALLENGE_TTL_SECONDS,
  PASSKEY_LOGIN_COOKIE,
  PASSKEY_REGISTER_COOKIE,
  passkeyRp,
  storeWebAuthnChallenge,
  verifyAndStoreRegistration,
  verifyLoginAssertion,
} from './passkeys'
import { revokeAllSessions, revokeSession, SessionStorageError } from './session'
import { hashUserId, logError, logEvent, tryLogEvent } from '../observability'
import { INVITE_FUNNEL_COOKIE, readInviteCorrFromCookie } from '../observability/inviteOAuthFunnel'
import { parseSignupOrigin, type SignupOrigin } from '../observability/signupOrigin'
import type { AppContext } from '../types'

const SESSION_COOKIE = 'session'
const STATE_COOKIE = 'oauth_state'
const NONCE_COOKIE = 'oauth_nonce'
const VERIFIER_COOKIE = 'oauth_verifier'
const REDIRECT_COOKIE = 'oauth_redirect'
const ORIGIN_COOKIE = 'oauth_origin'
const ONE_TAP_NONCE_COOKIE = 'onetap_nonce'
const OAUTH_COOKIES = [STATE_COOKIE, NONCE_COOKIE, VERIFIER_COOKIE, REDIRECT_COOKIE, ORIGIN_COOKIE]
const OAUTH_CONTEXT_TTL = 300
const SESSION_TTL = 30 * 24 * 60 * 60

type LoginMethod = 'google' | 'google_onetap' | 'passkey'

const KNOWN_OAUTH_ERRORS = new Set([
  'access_denied',
  'invalid_request',
  'unauthorized_client',
  'unsupported_response_type',
  'invalid_scope',
  'server_error',
  'temporarily_unavailable',
])

function cookieDomain(baseUrl: string): string | undefined {
  if (!baseUrl.startsWith('https')) return undefined
  const hostname = new URL(baseUrl).hostname
  const parts = hostname.split('.')
  // api.palpitae.com.br → .palpitae.com.br (shares with palpitae.com.br)
  return parts.length > 2 ? '.' + parts.slice(1).join('.') : undefined
}

function cookieOptions(baseUrl: string, maxAge?: number) {
  const domain = cookieDomain(baseUrl)
  return {
    httpOnly: true,
    secure: baseUrl.startsWith('https'),
    sameSite: 'Lax' as const,
    path: '/',
    ...(domain && { domain }),
    ...(maxAge !== undefined && { maxAge }),
  }
}

function clearCookieOptions(baseUrl: string) {
  const domain = cookieDomain(baseUrl)
  return { path: '/', ...(domain && { domain }) }
}

/**
 * Destino pós-login aceito: só caminho que resolve para a origem do frontend.
 * Vale para a query de `/auth/google` e de novo para o cookie no callback,
 * porque cookie também vem do navegador.
 */
function sameOriginDestination(value: string, frontendUrl: string): URL | null {
  if (!value) return null
  try {
    const parsed = new URL(value, frontendUrl)
    return parsed.origin === new URL(frontendUrl).origin ? parsed : null
  } catch {
    return null
  }
}

/**
 * Lê e apaga o contexto da tentativa (state, nonce, verifier, destino e origem).
 * O callback chama antes de qualquer ramo, então sucesso, recusa do Google,
 * state inválido, cookie vencido e falha na troca terminam sem deixar contexto
 * para a próxima tentativa.
 */
function takeOAuthContext(c: Context<AppContext>) {
  const context = {
    state: getCookie(c, STATE_COOKIE),
    nonce: getCookie(c, NONCE_COOKIE),
    verifier: getCookie(c, VERIFIER_COOKIE),
    redirect: getCookie(c, REDIRECT_COOKIE) ?? '',
    // O cookie vem do navegador: ausente ou fora da lista vira "desconhecida".
    signupOrigin: parseSignupOrigin(getCookie(c, ORIGIN_COOKIE)),
  }
  const clearOpts = clearCookieOptions(c.env.BASE_URL)
  for (const name of OAUTH_COOKIES) deleteCookie(c, name, clearOpts)
  return context
}

type LoginFailure =
  | 'session_expired'
  | 'state_mismatch'
  | 'email_conflict'
  | 'exchange_failed'
  | 'onetap_invalid'
  | 'passkey_invalid'

async function inviteCorrFromRequest(c: Context<AppContext>): Promise<string> {
  return readInviteCorrFromCookie(getCookie(c, INVITE_FUNNEL_COOKIE))
}

function recordLoginFailure(c: Context<AppContext>, reason: LoginFailure, inviteCorr: string) {
  logEvent(c.env.AE, 'login_failure', { blobs: [reason, inviteCorr] })
}

function failLogin(c: Context<AppContext>, reason: LoginFailure, inviteCorr: string) {
  recordLoginFailure(c, reason, inviteCorr)
  return c.redirect(`${c.env.FRONTEND_URL}?auth_error=${reason}`)
}

function upsertGoogleUser(c: Context<AppContext>, googleUser: GoogleUserInfo) {
  return upsertUser(c.env.DB, {
    email: googleUser.email,
    providerId: googleUser.sub,
    provider: 'google',
    name: googleUser.name,
    avatarUrl: googleUser.picture,
  })
}

async function createSession(
  c: Context<AppContext>,
  user: { id: string; email: string },
  {
    method,
    isNew,
    origem,
    inviteCorr,
  }: {
    method: LoginMethod
    isNew: boolean
    origem: SignupOrigin
    inviteCorr: string
  },
) {
  // Junto da escrita no D1, para a soma das origens bater com os cadastros.
  if (isNew) {
    tryLogEvent(c.env.AE, 'account_created', {
      blobs: [origem.category, origem.guideSlug, method, inviteCorr],
    })
  }

  const sessionToken = await signJwt(
    { sub: user.id, email: user.email, jti: crypto.randomUUID(), amr: method },
    c.env.JWT_SECRET,
    SESSION_TTL,
  )
  setCookie(c, SESSION_COOKIE, sessionToken, cookieOptions(c.env.BASE_URL, SESSION_TTL))
  tryLogEvent(c.env.AE, 'login_success', {
    blobs: [await hashUserId(user.id), inviteCorr, method],
  })
}

/** POSTs de One Tap e passkey: Origin obrigatório e igual a FRONTEND_URL. */
async function requireFrontendOrigin(c: Context<AppContext>, next: () => Promise<void>) {
  const origin = c.req.header('Origin')
  if (!origin || origin !== c.env.FRONTEND_URL) {
    return c.json({ error: 'Origem não autorizada' }, 403)
  }
  await next()
}

const registrationResponseBody = v.object({
  id: v.pipe(v.string(), v.minLength(1)),
  rawId: v.pipe(v.string(), v.minLength(1)),
  type: v.literal('public-key'),
  response: v.object({
    clientDataJSON: v.pipe(v.string(), v.minLength(1)),
    attestationObject: v.pipe(v.string(), v.minLength(1)),
    transports: v.optional(v.array(v.string())),
  }),
  authenticatorAttachment: v.optional(v.string()),
  clientExtensionResults: v.optional(v.record(v.string(), v.any())),
})

const authenticationResponseBody = v.object({
  id: v.pipe(v.string(), v.minLength(1)),
  rawId: v.pipe(v.string(), v.minLength(1)),
  type: v.literal('public-key'),
  response: v.object({
    clientDataJSON: v.pipe(v.string(), v.minLength(1)),
    authenticatorData: v.pipe(v.string(), v.minLength(1)),
    signature: v.pipe(v.string(), v.minLength(1)),
    userHandle: v.optional(v.string()),
  }),
  authenticatorAttachment: v.optional(v.string()),
  clientExtensionResults: v.optional(v.record(v.string(), v.any())),
})

export const authRouter = new Hono<AppContext>()

authRouter.get('/google', async (c) => {
  const state = generateState()
  const nonce = generateNonce()
  const { verifier, challenge } = await generatePkce()
  const redirectUri = `${c.env.BASE_URL}/auth/callback`

  const url = buildAuthUrl({
    clientId: c.env.GOOGLE_CLIENT_ID,
    redirectUri,
    state,
    nonce,
    codeChallenge: challenge,
  })

  const tempOpts = cookieOptions(c.env.BASE_URL, OAUTH_CONTEXT_TTL)
  setCookie(c, STATE_COOKIE, state, tempOpts)
  setCookie(c, NONCE_COOKIE, nonce, tempOpts)
  setCookie(c, VERIFIER_COOKIE, verifier, tempOpts)

  const origin = c.req.query('origem') ?? ''
  const originIsKnown = parseSignupOrigin(origin).category !== 'desconhecida'
  setCookie(c, ORIGIN_COOKIE, originIsKnown ? origin : '', tempOpts)

  const destination = sameOriginDestination(c.req.query('redirect') ?? '', c.env.FRONTEND_URL)
  const redirectPath = destination
    ? destination.pathname + destination.search + destination.hash
    : ''
  setCookie(c, REDIRECT_COOKIE, redirectPath, tempOpts)

  return c.redirect(url)
})

authRouter.get('/google/one-tap', (c) => {
  const nonce = generateNonce()
  setCookie(c, ONE_TAP_NONCE_COOKIE, nonce, cookieOptions(c.env.BASE_URL, OAUTH_CONTEXT_TTL))
  c.header('Cache-Control', 'no-store')
  return c.json({ clientId: c.env.GOOGLE_CLIENT_ID, nonce })
})

const oneTapBody = v.object({
  credential: v.pipe(v.string(), v.minLength(1)),
  origem: v.optional(v.string()),
})

authRouter.post(
  '/google/one-tap',
  requireFrontendOrigin,
  validateJson(oneTapBody, () => 'Credencial ou origem inválida'),
  async (c) => {
    const { credential, origem } = c.req.valid('json')
    const nonce = getCookie(c, ONE_TAP_NONCE_COOKIE)
    deleteCookie(c, ONE_TAP_NONCE_COOKIE, clearCookieOptions(c.env.BASE_URL))
    const inviteCorr = await inviteCorrFromRequest(c)
    const googleUser = nonce
      ? await verifyGoogleIdToken(credential, c.env.GOOGLE_CLIENT_ID, nonce).catch(() => null)
      : null
    if (!googleUser) {
      recordLoginFailure(c, 'onetap_invalid', inviteCorr)
      return c.json({ error: 'onetap_invalid' }, 401)
    }

    try {
      const user = await upsertGoogleUser(c, googleUser)
      await createSession(c, user, {
        method: 'google_onetap',
        isNew: user.isNew,
        origem: parseSignupOrigin(origem),
        inviteCorr,
      })
      return c.json({ ok: true })
    } catch (error) {
      if (!(error instanceof EmailConflictError)) throw error
      recordLoginFailure(c, 'email_conflict', inviteCorr)
      return c.json({ error: 'email_conflict' }, 409)
    }
  },
)

authRouter.get('/callback', async (c) => {
  const { code, state, error } = c.req.query()
  const oauth = takeOAuthContext(c)
  const inviteCorr = await inviteCorrFromRequest(c)

  if (error) {
    const errorCode = KNOWN_OAUTH_ERRORS.has(error) ? error : 'other'
    logEvent(c.env.AE, 'oauth_error', { blobs: [errorCode, inviteCorr] })
    return c.redirect(`${c.env.FRONTEND_URL}?auth_error=${encodeURIComponent(errorCode)}`)
  }

  const { state: storedState, nonce: storedNonce, verifier: codeVerifier, signupOrigin } = oauth

  if (!storedState || !storedNonce || !codeVerifier) {
    return failLogin(c, 'session_expired', inviteCorr)
  }

  if (state !== storedState) {
    return failLogin(c, 'state_mismatch', inviteCorr)
  }

  try {
    const tokens = await exchangeCode({
      code,
      codeVerifier,
      clientId: c.env.GOOGLE_CLIENT_ID,
      clientSecret: c.env.GOOGLE_CLIENT_SECRET,
      redirectUri: `${c.env.BASE_URL}/auth/callback`,
    })

    const googleUser = await verifyGoogleIdToken(
      tokens.id_token,
      c.env.GOOGLE_CLIENT_ID,
      storedNonce,
    )

    const user = await upsertGoogleUser(c, googleUser)
    await createSession(c, user, {
      method: 'google',
      isNew: user.isNew,
      origem: signupOrigin,
      inviteCorr,
    })

    const destination = sameOriginDestination(oauth.redirect, c.env.FRONTEND_URL)
    return c.redirect(destination?.toString() ?? c.env.FRONTEND_URL)
  } catch (err) {
    // E-mail de outra conta: motivo próprio, sem sessão e sem mexer nas contas.
    if (err instanceof EmailConflictError) {
      return failLogin(c, 'email_conflict', inviteCorr)
    }
    console.error('OAuth callback failed:', err)
    return failLogin(c, 'exchange_failed', inviteCorr)
  }
})

authRouter.post('/logout', async (c) => {
  const token = getCookie(c, SESSION_COOKIE)
  // O cookie sai do navegador mesmo se a revogação no D1 falhar.
  deleteCookie(c, SESSION_COOKIE, clearCookieOptions(c.env.BASE_URL))
  if (token) {
    try {
      await revokeSession(token, c.env.JWT_SECRET, c.env.DB)
    } catch (error) {
      logError(c.env.AE, 'security_storage_error', '[auth] Revogação no logout falhou:', error, {
        blobs: ['logout'],
      })
      return c.json({ error: 'Não foi possível encerrar a sessão no servidor' }, 503)
    }
  }
  return c.json({ ok: true })
})

authRouter.post('/logout-all', requireAuth, async (c) => {
  const userId = c.get('userId')
  try {
    await revokeAllSessions(userId, c.env.DB)
  } catch (error) {
    logError(
      c.env.AE,
      'security_storage_error',
      '[auth] Saída de todas as sessões falhou:',
      error,
      {
        blobs: ['logout_all'],
      },
    )
    return c.json({ error: 'Não foi possível encerrar as sessões no servidor' }, 503)
  }
  deleteCookie(c, SESSION_COOKIE, clearCookieOptions(c.env.BASE_URL))
  logEvent(c.env.AE, 'logout_all', { blobs: [await hashUserId(userId)] })
  return c.json({ ok: true })
})

async function rejectPasskeyReauthIfNeeded(c: Context<AppContext>) {
  const session = await resolveSession(c)
  if (session && 'payload' in session && session.payload.amr === 'passkey') {
    return c.json({ error: 'passkey_reauth_required' }, 403)
  }
  return null
}

authRouter.post('/passkeys/register/options', requireFrontendOrigin, requireAuth, async (c) => {
  const reauth = await rejectPasskeyReauthIfNeeded(c)
  if (reauth) return reauth

  const userId = c.get('userId')
  const email = c.get('userEmail')
  const profile = await c.env.DB.prepare('SELECT nickname FROM profiles WHERE user_id = ?')
    .bind(userId)
    .first<{ nickname: string | null }>()
  const rp = passkeyRp(c.env.FRONTEND_URL)
  const options = await buildRegistrationOptions(
    c.env.DB,
    { id: userId, email, name: profile?.nickname },
    rp,
  )
  const challengeId = await storeWebAuthnChallenge(c.env.DB, {
    purpose: 'register',
    challenge: options.challenge,
    userId,
    ttlSeconds: PASSKEY_CHALLENGE_TTL_SECONDS,
  })
  setCookie(
    c,
    PASSKEY_REGISTER_COOKIE,
    challengeId,
    cookieOptions(c.env.BASE_URL, PASSKEY_CHALLENGE_TTL_SECONDS),
  )
  c.header('Cache-Control', 'no-store')
  return c.json(options)
})

authRouter.post(
  '/passkeys/register/verify',
  requireFrontendOrigin,
  requireAuth,
  validateJson(registrationResponseBody, () => 'Resposta de passkey inválida'),
  async (c) => {
    const reauth = await rejectPasskeyReauthIfNeeded(c)
    if (reauth) return reauth

    const userId = c.get('userId')
    const challengeId = getCookie(c, PASSKEY_REGISTER_COOKIE)
    deleteCookie(c, PASSKEY_REGISTER_COOKIE, clearCookieOptions(c.env.BASE_URL))
    if (!challengeId) {
      return c.json({ error: 'passkey_invalid' }, 401)
    }

    const challenge = await consumeWebAuthnChallenge(c.env.DB, {
      id: challengeId,
      purpose: 'register',
      userId,
    })
    if (!challenge) {
      return c.json({ error: 'passkey_invalid' }, 401)
    }

    const result = await verifyAndStoreRegistration(
      c.env.DB,
      userId,
      c.req.valid('json') as Parameters<typeof verifyAndStoreRegistration>[2],
      challenge,
      passkeyRp(c.env.FRONTEND_URL),
    )
    if (!result.ok) {
      if (result.reason === 'limit') {
        return c.json(
          { error: 'passkey_limit', max: MAX_PASSKEYS_PER_USER },
          409,
        )
      }
      return c.json({ error: 'passkey_invalid' }, 401)
    }

    tryLogEvent(c.env.AE, 'passkey_registered', {
      blobs: [await hashUserId(userId)],
    })
    return c.json({ ok: true })
  },
)

authRouter.post('/passkeys/login/options', requireFrontendOrigin, async (c) => {
  const options = await buildLoginOptions(passkeyRp(c.env.FRONTEND_URL))
  const challengeId = await storeWebAuthnChallenge(c.env.DB, {
    purpose: 'login',
    challenge: options.challenge,
    ttlSeconds: PASSKEY_CHALLENGE_TTL_SECONDS,
  })
  setCookie(
    c,
    PASSKEY_LOGIN_COOKIE,
    challengeId,
    cookieOptions(c.env.BASE_URL, PASSKEY_CHALLENGE_TTL_SECONDS),
  )
  c.header('Cache-Control', 'no-store')
  return c.json(options)
})

authRouter.post(
  '/passkeys/login/verify',
  requireFrontendOrigin,
  validateJson(authenticationResponseBody, () => 'Resposta de passkey inválida'),
  async (c) => {
    const challengeId = getCookie(c, PASSKEY_LOGIN_COOKIE)
    deleteCookie(c, PASSKEY_LOGIN_COOKIE, clearCookieOptions(c.env.BASE_URL))
    const inviteCorr = await inviteCorrFromRequest(c)
    if (!challengeId) {
      recordLoginFailure(c, 'passkey_invalid', inviteCorr)
      return c.json({ error: 'passkey_invalid' }, 401)
    }

    const challenge = await consumeWebAuthnChallenge(c.env.DB, {
      id: challengeId,
      purpose: 'login',
    })
    if (!challenge) {
      recordLoginFailure(c, 'passkey_invalid', inviteCorr)
      return c.json({ error: 'passkey_invalid' }, 401)
    }

    const result = await verifyLoginAssertion(
      c.env.DB,
      c.req.valid('json') as Parameters<typeof verifyLoginAssertion>[1],
      challenge,
      passkeyRp(c.env.FRONTEND_URL),
    )
    if (!result.ok) {
      recordLoginFailure(c, 'passkey_invalid', inviteCorr)
      return c.json({ error: 'passkey_invalid' }, 401)
    }

    await createSession(c, { id: result.userId, email: result.email }, {
      method: 'passkey',
      isNew: false,
      origem: parseSignupOrigin(undefined),
      inviteCorr,
    })
    return c.json({ ok: true })
  },
)

authRouter.get('/passkeys', requireAuth, async (c) => {
  const passkeys = await listPasskeysForUser(c.env.DB, c.get('userId'))
  c.header('Cache-Control', 'no-store')
  return c.json({ passkeys })
})

authRouter.delete('/passkeys/:id', requireFrontendOrigin, requireAuth, async (c) => {
  const credentialId = c.req.param('id')
  const deleted = await deletePasskeyForUser(c.env.DB, c.get('userId'), credentialId)
  if (!deleted) return c.json({ error: 'passkey_not_found' }, 404)
  return c.json({ ok: true })
})

authRouter.get('/me', async (c) => {
  const token = getCookie(c, SESSION_COOKIE)
  if (!token) return c.json({ authenticated: false }, 200)

  const session = await resolveSession(c)
  if (!session || 'error' in session) {
    if (session?.error instanceof SessionStorageError) {
      return c.json({ error: 'Sessão indisponível' }, 503)
    }
    return c.json({ authenticated: false }, 200)
  }
  const userId = session.payload.sub

  const user = await c.env.DB.prepare(
    'SELECT u.id, u.email, p.nickname, p.avatar_url FROM users u LEFT JOIN profiles p ON p.user_id = u.id WHERE u.id = ?',
  )
    .bind(userId)
    .first<{
      id: string
      email: string
      nickname: string | null
      avatar_url: string | null
    }>()

  // Conta apagada entre a validação da sessão e esta leitura.
  if (!user) return c.json({ authenticated: false }, 200)

  return c.json({
    user: {
      ...user,
      feature_flags: getFeatureFlags(user.email),
    },
  })
})
