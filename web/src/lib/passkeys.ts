import {
  startAuthentication,
  startRegistration,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
} from '@simplewebauthn/browser'
import { buildApiUrl } from '../config'

export type PasskeyListItem = {
  id: string
  deviceType: string
  backedUp: boolean
  transports: string[]
  createdAt: string
  lastUsedAt: string | null
}

const JSON_HEADERS = { 'Content-Type': 'application/json' }

async function postJson<T>(path: string, body?: unknown): Promise<{ res: Response; data: T }> {
  const res = await fetch(buildApiUrl(path), {
    method: 'POST',
    credentials: 'include',
    headers: body === undefined ? undefined : JSON_HEADERS,
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  let data = undefined as T
  try {
    data = (await res.json()) as T
  } catch {}
  return { res, data }
}

export async function supportsImmediateGet(): Promise<boolean> {
  const cred = globalThis.PublicKeyCredential
  if (!cred || typeof cred.getClientCapabilities !== 'function') return false
  try {
    const caps = await cred.getClientCapabilities()
    return caps.immediateGet === true
  } catch {
    return false
  }
}

export async function platformAuthenticatorAvailable(): Promise<boolean> {
  const cred = globalThis.PublicKeyCredential
  if (!cred || typeof cred.isUserVerifyingPlatformAuthenticatorAvailable !== 'function') {
    return false
  }
  try {
    return await cred.isUserVerifyingPlatformAuthenticatorAvailable()
  } catch {
    return false
  }
}

export async function listPasskeys(): Promise<PasskeyListItem[]> {
  const res = await fetch(buildApiUrl('/auth/passkeys'), { credentials: 'include' })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  const data = (await res.json()) as { passkeys: PasskeyListItem[] }
  return data.passkeys
}

export async function deletePasskey(id: string): Promise<void> {
  const res = await fetch(buildApiUrl(`/auth/passkeys/${encodeURIComponent(id)}`), {
    method: 'DELETE',
    credentials: 'include',
  })
  if (res.status === 404) throw new Error('passkey_missing')
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
}

export async function registerPasskey(): Promise<'ok' | 'limit' | 'reauth' | 'invalid'> {
  const { res: optionsRes, data: options } = await postJson<PublicKeyCredentialCreationOptionsJSON>(
    '/auth/passkeys/register/options',
  )
  if (optionsRes.status === 403) return 'reauth'
  if (!optionsRes.ok) return 'invalid'

  const attestation = await startRegistration({ optionsJSON: options })
  const { res } = await postJson<{ error?: string }>('/auth/passkeys/register/verify', attestation)
  if (res.ok) return 'ok'
  if (res.status === 409) return 'limit'
  return 'invalid'
}

export async function loginWithPasskey(): Promise<boolean> {
  const { res: optionsRes, data: options } = await postJson<PublicKeyCredentialRequestOptionsJSON>(
    '/auth/passkeys/login/options',
  )
  if (!optionsRes.ok) return false

  const assertion = await startAuthentication({ optionsJSON: options })
  const { res } = await postJson('/auth/passkeys/login/verify', assertion)
  return res.ok
}

/**
 * Quick sign-in do Chrome: tenta o seletor imediato sem UI quando não há
 * credencial local. Qualquer falha (incluindo NotAllowedError) devolve
 * 'fallback' para o fluxo Google atual.
 */
export async function tryImmediatePasskeyLogin(): Promise<'ok' | 'fallback'> {
  if (!(await supportsImmediateGet())) return 'fallback'
  try {
    const { res: optionsRes, data: options } =
      await postJson<PublicKeyCredentialRequestOptionsJSON>('/auth/passkeys/login/options')
    if (!optionsRes.ok) return 'fallback'

    const assertion = await startAuthentication({
      optionsJSON: options,
      overrideGetOptions: (opts) => Object.assign({}, opts, { uiMode: 'immediate' }),
    })
    const { res } = await postJson('/auth/passkeys/login/verify', assertion)
    return res.ok ? 'ok' : 'fallback'
  } catch {
    return 'fallback'
  }
}
