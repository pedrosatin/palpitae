import type { Context } from 'hono'
import { deleteCookie, setCookie } from 'hono/cookie'
import type { AppContext, Env } from '../types'

export const SESSION_COOKIE = 'session'
const SESSION_MARKER = 'has_session'

type CookieEnv = Pick<Env, 'BASE_URL' | 'COOKIE_PREFIX' | 'COOKIE_DOMAIN'>

/** Nome do cookie com o `COOKIE_PREFIX` do ambiente (vazio na produção). */
export function cookieName(env: Pick<Env, 'COOKIE_PREFIX'>, name: string): string {
  return `${env.COOKIE_PREFIX ?? ''}${name}`
}

/**
 * Domínio dos cookies. Sem `COOKIE_DOMAIN`, é o host do BASE_URL sem o primeiro
 * rótulo: `api.palpitae.com.br` vira `.palpitae.com.br`, que o site também lê.
 * Sem HTTPS (dev local) o cookie fica preso ao host.
 */
function cookieDomain(env: CookieEnv): string | undefined {
  if (!env.BASE_URL.startsWith('https')) return undefined
  const configured = env.COOKIE_DOMAIN?.trim()
  if (configured) return configured
  const parts = new URL(env.BASE_URL).hostname.split('.')
  return parts.length > 2 ? '.' + parts.slice(1).join('.') : undefined
}

export function cookieOptions(env: CookieEnv, maxAge?: number) {
  const domain = cookieDomain(env)
  return {
    httpOnly: true,
    secure: env.BASE_URL.startsWith('https'),
    sameSite: 'Lax' as const,
    path: '/',
    ...(domain && { domain }),
    ...(maxAge !== undefined && { maxAge }),
  }
}

export function clearCookieOptions(env: CookieEnv) {
  const domain = cookieDomain(env)
  return { path: '/', ...(domain && { domain }) }
}

export function setSessionCookies(c: Context<AppContext>, sessionToken: string, maxAge: number) {
  const options = cookieOptions(c.env, maxAge)
  setCookie(c, cookieName(c.env, SESSION_COOKIE), sessionToken, options)
  setCookie(c, cookieName(c.env, SESSION_MARKER), '1', { ...options, httpOnly: false })
}

export function clearSessionCookies(c: Context<AppContext>) {
  const options = clearCookieOptions(c.env)
  deleteCookie(c, cookieName(c.env, SESSION_COOKIE), options)
  deleteCookie(c, cookieName(c.env, SESSION_MARKER), options)
}
