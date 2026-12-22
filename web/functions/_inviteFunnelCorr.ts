import { cookieName, type DeployEnv } from './_deployEnv'

/**
 * Cookie anônimo do funil convite → OAuth (24 h). Espelha o contrato de
 * `api/src/observability/inviteOAuthFunnel.ts` — a Pages Function não importa a API.
 */

export const INVITE_FUNNEL_COOKIE = 'invite_funnel'
export const INVITE_CORR_HEADER = 'X-Palpitae-Invite-Corr'
export const INVITE_SESSION_HEADER = 'X-Palpitae-Invite-Session'
export const INVITE_FUNNEL_TTL_SECONDS = 24 * 60 * 60
export const SESSION_COOKIE = 'session'

const TOKEN_RE = /^v1\.([0-9a-f]{32})\.(\d{1,12})$/

function hexEncode(bytes: Uint8Array): string {
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')
}

export async function hashInviteCorrToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))
  return hexEncode(new Uint8Array(digest, 0, 8))
}

export function formatInviteFunnelCookie(token: string, issuedSec: number): string {
  return `v1.${token}.${issuedSec}`
}

export function mintInviteFunnelToken(): string {
  const bytes = new Uint8Array(16)
  crypto.getRandomValues(bytes)
  return hexEncode(bytes)
}

export async function readInviteCorrFromCookie(
  raw: string | undefined,
  nowMs: number = Date.now(),
): Promise<string> {
  if (!raw) return ''
  const match = TOKEN_RE.exec(raw)
  if (!match) return ''
  const issuedSec = Number(match[2])
  if (!Number.isFinite(issuedSec)) return ''
  const ageSec = nowMs / 1000 - issuedSec
  if (ageSec < 0 || ageSec > INVITE_FUNNEL_TTL_SECONDS) return ''
  return hashInviteCorrToken(match[1])
}

/**
 * Reusa o cookie vigente na janela de 24 h; senão emite um novo (primeiro toque).
 */
export async function resolveInviteFunnelCookie(
  existing: string | undefined,
  nowMs: number = Date.now(),
): Promise<{ value: string; corrHash: string; reused: boolean }> {
  const existingHash = await readInviteCorrFromCookie(existing, nowMs)
  if (existing && existingHash) {
    return { value: existing, corrHash: existingHash, reused: true }
  }
  const token = mintInviteFunnelToken()
  const issuedSec = Math.floor(nowMs / 1000)
  const value = formatInviteFunnelCookie(token, issuedSec)
  return { value, corrHash: await hashInviteCorrToken(token), reused: false }
}

/** Lê um cookie pelo nome no header Cookie da requisição. */
export function readRequestCookie(request: Request, name: string): string | undefined {
  const header = request.headers.get('Cookie')
  if (!header) return undefined
  for (const part of header.split(';')) {
    const trimmed = part.trim()
    const eq = trimmed.indexOf('=')
    if (eq <= 0) continue
    if (trimmed.slice(0, eq) === name) return trimmed.slice(eq + 1)
  }
  return undefined
}

/**
 * Domain compartilhado com a API (`api.palpitae.com.br`), para o callback OAuth
 * ler o mesmo cookie. Em host local ou sem HTTPS o Domain fica omitido. Os hosts
 * da homologação têm caso próprio: sem ele, um COOKIE_DOMAIN esquecido no projeto
 * Pages gravaria o cookie no Domain da produção.
 */
export function inviteFunnelCookieDomain(
  hostname: string,
  secure: boolean,
  configured?: string,
): string | undefined {
  if (!secure) return undefined
  if (configured?.trim()) return configured.trim()
  if (hostname === 'homolog.palpitae.com.br' || hostname.endsWith('.homolog.palpitae.com.br')) {
    return '.homolog.palpitae.com.br'
  }
  if (hostname === 'palpitae.com.br' || hostname.endsWith('.palpitae.com.br')) {
    return '.palpitae.com.br'
  }
  return undefined
}

/** Cabeçalho Set-Cookie do funil (HttpOnly, 24 h, SameSite=Lax). */
export function buildInviteFunnelSetCookie(
  value: string,
  requestUrl: string,
  maxAge: number = INVITE_FUNNEL_TTL_SECONDS,
  deploy: DeployEnv = {},
): string {
  const url = new URL(requestUrl)
  const secure = url.protocol === 'https:'
  const domain = inviteFunnelCookieDomain(url.hostname, secure, deploy.COOKIE_DOMAIN)
  const parts = [
    `${cookieName(deploy, INVITE_FUNNEL_COOKIE)}=${value}`,
    'Path=/',
    `Max-Age=${maxAge}`,
    'SameSite=Lax',
    'HttpOnly',
  ]
  if (secure) parts.push('Secure')
  if (domain) parts.push(`Domain=${domain}`)
  return parts.join('; ')
}
