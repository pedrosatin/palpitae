import {
  bufferToBase64URLString,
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

export type RegisterPasskeyResult = 'ok' | 'limit' | 'reauth' | 'duplicate' | 'cancelled' | 'invalid'
export type LoginPasskeyResult = 'ok' | 'cancelled' | 'failed'

const JSON_HEADERS = { 'Content-Type': 'application/json' }

type PublicKeyCredentialSignals = {
  signalUnknownCredential?: (options: {
    rpId: string
    credentialId: string
  }) => Promise<void>
  signalAllAcceptedCredentials?: (options: {
    rpId: string
    userId: string
    allAcceptedCredentialIds: string[]
  }) => Promise<void>
}

let immediateSupported: boolean | null = null
let cachedLoginOptions: PublicKeyCredentialRequestOptionsJSON | null = null
let loginOptionsInflight: Promise<PublicKeyCredentialRequestOptionsJSON | null> | null = null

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

function isDomException(error: unknown, name: string): boolean {
  return (
    typeof DOMException !== 'undefined' &&
    error instanceof DOMException &&
    error.name === name
  )
}

function cancelOpenOneTap(): void {
  try {
    window.google?.accounts.id.cancel()
  } catch {}
}

function discardLoginOptions(): void {
  cachedLoginOptions = null
}

async function fetchLoginOptions(): Promise<PublicKeyCredentialRequestOptionsJSON | null> {
  const { res, data } = await postJson<PublicKeyCredentialRequestOptionsJSON>(
    '/auth/passkeys/login/options',
  )
  if (!res.ok) return null
  return data
}

async function ensureImmediateLoginOptions(): Promise<PublicKeyCredentialRequestOptionsJSON | null> {
  if (cachedLoginOptions) return cachedLoginOptions
  if (loginOptionsInflight) return loginOptionsInflight

  loginOptionsInflight = (async () => {
    const capsPromise = supportsImmediateGet()
    const optionsPromise = fetchLoginOptions()
    const [supported, options] = await Promise.all([capsPromise, optionsPromise])
    if (!supported || !options) {
      discardLoginOptions()
      return null
    }
    cachedLoginOptions = options
    return options
  })()

  try {
    return await loginOptionsInflight
  } finally {
    loginOptionsInflight = null
  }
}

function takeLoginOptions(): PublicKeyCredentialRequestOptionsJSON | null {
  const options = cachedLoginOptions
  cachedLoginOptions = null
  return options
}

export function prefetchImmediateLoginOptions(): void {
  void ensureImmediateLoginOptions()
}

export async function supportsImmediateGet(): Promise<boolean> {
  if (immediateSupported !== null) return immediateSupported
  const cred = globalThis.PublicKeyCredential
  if (!cred || typeof cred.getClientCapabilities !== 'function') {
    immediateSupported = false
    return false
  }
  try {
    const caps = await cred.getClientCapabilities()
    immediateSupported = caps.immediateGet === true
    return immediateSupported
  } catch {
    immediateSupported = false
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

export function passkeysSupported(): boolean {
  return typeof globalThis.PublicKeyCredential !== 'undefined'
}

export function userHandleFromUserId(userId: string): string {
  return bufferToBase64URLString(new TextEncoder().encode(userId).buffer)
}

export async function signalUnknownCredential(credentialId: string): Promise<void> {
  const cred = globalThis.PublicKeyCredential as typeof PublicKeyCredential &
    PublicKeyCredentialSignals
  if (typeof cred?.signalUnknownCredential !== 'function') return
  try {
    await cred.signalUnknownCredential({
      rpId: window.location.hostname,
      credentialId,
    })
  } catch {}
}

export async function signalAllAcceptedCredentials(
  userId: string,
  credentialIds: string[],
): Promise<void> {
  const cred = globalThis.PublicKeyCredential as typeof PublicKeyCredential &
    PublicKeyCredentialSignals
  if (typeof cred?.signalAllAcceptedCredentials !== 'function') return
  try {
    await cred.signalAllAcceptedCredentials({
      rpId: window.location.hostname,
      userId: userHandleFromUserId(userId),
      allAcceptedCredentialIds: credentialIds,
    })
  } catch {}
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

export async function registerPasskey(): Promise<RegisterPasskeyResult> {
  const { res: optionsRes, data: options } = await postJson<
    PublicKeyCredentialCreationOptionsJSON & { error?: string }
  >('/auth/passkeys/register/options')
  if (optionsRes.status === 403) {
    return options.error === 'passkey_reauth_required' ? 'reauth' : 'invalid'
  }
  if (!optionsRes.ok) return 'invalid'

  try {
    const attestation = await startRegistration({ optionsJSON: options })
    const { res } = await postJson<{ error?: string }>('/auth/passkeys/register/verify', attestation)
    if (res.ok) return 'ok'
    if (res.status === 409) return 'limit'
    return 'invalid'
  } catch (error) {
    if (isDomException(error, 'NotAllowedError')) return 'cancelled'
    if (isDomException(error, 'InvalidStateError')) return 'duplicate'
    return 'invalid'
  }
}

export async function loginWithPasskey(): Promise<LoginPasskeyResult> {
  const { res: optionsRes, data: options } = await postJson<PublicKeyCredentialRequestOptionsJSON>(
    '/auth/passkeys/login/options',
  )
  if (!optionsRes.ok) return 'failed'

  try {
    const assertion = await startAuthentication({ optionsJSON: options })
    const { res } = await postJson('/auth/passkeys/login/verify', assertion)
    if (res.status === 401) {
      void signalUnknownCredential(assertion.id)
      return 'failed'
    }
    return res.ok ? 'ok' : 'failed'
  } catch (error) {
    if (isDomException(error, 'NotAllowedError')) return 'cancelled'
    return 'failed'
  }
}

export async function tryImmediatePasskeyLogin(): Promise<'ok' | 'fallback'> {
  cancelOpenOneTap()
  if (!(await supportsImmediateGet())) return 'fallback'

  let options = takeLoginOptions()
  if (!options) {
    options = await ensureImmediateLoginOptions()
    options = takeLoginOptions() ?? options
  }
  if (!options) return 'fallback'

  try {
    const assertion = await startAuthentication({
      optionsJSON: options,
      overrideGetOptions: (opts) => Object.assign({}, opts, { uiMode: 'immediate' }),
    })
    const { res } = await postJson('/auth/passkeys/login/verify', assertion)
    if (res.status === 401) {
      void signalUnknownCredential(assertion.id)
      prefetchImmediateLoginOptions()
      return 'fallback'
    }
    if (!res.ok) {
      prefetchImmediateLoginOptions()
      return 'fallback'
    }
    prefetchImmediateLoginOptions()
    return 'ok'
  } catch {
    discardLoginOptions()
    prefetchImmediateLoginOptions()
    return 'fallback'
  }
}

export function __resetPasskeyPrefetchForTests(): void {
  immediateSupported = null
  cachedLoginOptions = null
  loginOptionsInflight = null
}
