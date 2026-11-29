import { hexEncode } from '../auth/encoding'

export const INVITE_FUNNEL_COOKIE = 'invite_funnel'
export const INVITE_CORR_HEADER = 'X-Palpitae-Invite-Corr'
export const INVITE_SESSION_HEADER = 'X-Palpitae-Invite-Session'
export const INVITE_FUNNEL_TTL_SECONDS = 24 * 60 * 60
export const INVITE_CORR_HEX_RE = /^[0-9a-f]{16}$/

export type InviteAuthFlag = 'ja_autenticado' | ''

export type InviteOAuthOutcome =
  | 'login_success'
  | 'oauth_technical_failure'
  | 'ja_autenticado'
  | 'unknown'

export interface InviteOAuthFunnelTotals {
  opens: number
  opensWithCorrelation: number
  alreadyAuthedOpens: number
  alreadyAuthedCorrelations: number
  correlatedLogins: number
  technicalFailures: number
  unknownExits: number
  uniqueCorrelations: number
  attributionWindowHours: number
}

type AeRow = Record<string, unknown>

/** Hash estável do token do cookie: 64 bits em hex, sem o valor cru no AE. */
export async function hashInviteCorrToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))
  return hexEncode(new Uint8Array(digest, 0, 8))
}

/** Aceita só o hash de 16 hex que a Function envia; qualquer outro valor some. */
export function parseInviteCorrHash(raw: unknown): string {
  return typeof raw === 'string' && INVITE_CORR_HEX_RE.test(raw) ? raw : ''
}

export function parseInviteAuthFlag(raw: unknown): InviteAuthFlag {
  return raw === 'ja_autenticado' || raw === '1' ? 'ja_autenticado' : ''
}

/**
 * Cookie `v1.<token32hex>.<unixIssued>`. Devolve o hash se o valor é válido e
 * ainda está dentro das 24 h; senão string vazia (cookie ausente, vencido ou
 * adulterado não correlaciona).
 */
export async function readInviteCorrFromCookie(
  raw: string | undefined,
  nowMs: number = Date.now(),
): Promise<string> {
  if (!raw) return ''
  const match = /^v1\.([0-9a-f]{32})\.(\d{1,12})$/.exec(raw)
  if (!match) return ''
  const issuedSec = Number(match[2])
  if (!Number.isFinite(issuedSec)) return ''
  const ageSec = nowMs / 1000 - issuedSec
  if (ageSec < 0 || ageSec > INVITE_FUNNEL_TTL_SECONDS) return ''
  return hashInviteCorrToken(match[1])
}

/** Monta o valor do cookie a partir do token e do instante de emissão. */
export function formatInviteFunnelCookie(token: string, issuedSec: number): string {
  return `v1.${token}.${issuedSec}`
}

/** Token aleatório de 16 bytes em hex (32 chars). */
export function mintInviteFunnelToken(): string {
  const bytes = new Uint8Array(16)
  crypto.getRandomValues(bytes)
  return hexEncode(bytes)
}

/**
 * Reusa o cookie vigente; se faltou ou venceu, emite um novo. Aberturas
 * repetidas na janela de 24 h compartilham a mesma correlação (primeiro toque).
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

interface OpenRow {
  corr: string
  alreadyAuthed: boolean
  opens: number
}

interface OutcomeRow {
  corr: string
  success: number
  technicalFailure: number
}

function asCount(value: unknown): number {
  const n = Number(value ?? 0)
  return Number.isFinite(n) && n > 0 ? n : 0
}

/**
 * Junta aberturas e desfechos OAuth pela correlação. Sem evidência de sucesso
 * nem de falha técnica, a saída fica em `unknown` — nunca "abandono por falta
 * de conta Google". Logins sem correlação não entram (não são do convite).
 */
export function summarizeInviteOAuthFunnel(
  openRows: AeRow[],
  outcomeRows: AeRow[],
): InviteOAuthFunnelTotals {
  const opensByCorr = new Map<string, OpenRow>()
  let opens = 0
  let opensWithCorrelation = 0
  let alreadyAuthedOpens = 0

  for (const row of openRows) {
    const count = asCount(row.events ?? row.opens)
    if (!count) continue
    opens += count
    const corr = parseInviteCorrHash(row.corr ?? row.blob2)
    const alreadyAuthed = parseInviteAuthFlag(row.auth_flag ?? row.blob3) === 'ja_autenticado'
    if (alreadyAuthed) alreadyAuthedOpens += count
    if (!corr) continue
    opensWithCorrelation += count
    const prev = opensByCorr.get(corr)
    if (prev) {
      prev.opens += count
      prev.alreadyAuthed = prev.alreadyAuthed || alreadyAuthed
    } else {
      opensByCorr.set(corr, { corr, alreadyAuthed, opens: count })
    }
  }

  const outcomesByCorr = new Map<string, OutcomeRow>()
  for (const row of outcomeRows) {
    const corr = parseInviteCorrHash(row.corr ?? row.blob3)
    if (!corr) continue
    const count = asCount(row.events ?? row.count)
    if (!count) continue
    const event = String(row.event_type ?? row.blob1 ?? '')
    let entry = outcomesByCorr.get(corr)
    if (!entry) {
      entry = { corr, success: 0, technicalFailure: 0 }
      outcomesByCorr.set(corr, entry)
    }
    if (event === 'login_success') entry.success += count
    else if (event === 'login_failure' || event === 'oauth_error') entry.technicalFailure += count
  }

  let alreadyAuthedCorrelations = 0
  let correlatedLogins = 0
  let technicalFailures = 0
  let unknownExits = 0

  for (const open of opensByCorr.values()) {
    const outcome = outcomesByCorr.get(open.corr)
    const classified = classifyInviteOAuthCorrelation({
      alreadyAuthed: open.alreadyAuthed,
      hasLoginSuccess: (outcome?.success ?? 0) > 0,
      hasTechnicalFailure: (outcome?.technicalFailure ?? 0) > 0,
    })
    if (classified === 'login_success') correlatedLogins += 1
    else if (classified === 'ja_autenticado') alreadyAuthedCorrelations += 1
    else if (classified === 'oauth_technical_failure') technicalFailures += 1
    else if (classified === 'unknown') unknownExits += 1
  }

  return {
    opens,
    opensWithCorrelation,
    alreadyAuthedOpens,
    alreadyAuthedCorrelations,
    correlatedLogins,
    technicalFailures,
    unknownExits,
    uniqueCorrelations: opensByCorr.size,
    attributionWindowHours: INVITE_FUNNEL_TTL_SECONDS / 3600,
  }
}

/** Prioridade: sucesso → autenticado na abertura → falha técnica → desconhecido. */
export function classifyInviteOAuthCorrelation(input: {
  alreadyAuthed: boolean
  hasLoginSuccess: boolean
  hasTechnicalFailure: boolean
}): InviteOAuthOutcome {
  if (input.hasLoginSuccess) return 'login_success'
  if (input.alreadyAuthed) return 'ja_autenticado'
  if (input.hasTechnicalFailure) return 'oauth_technical_failure'
  return 'unknown'
}
