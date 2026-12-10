import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type AuthenticatorTransport,
  type RegistrationResponseJSON,
} from '@simplewebauthn/server'
import { isoUint8Array } from '@simplewebauthn/server/helpers'

export const PASSKEY_CHALLENGE_COOKIE = 'passkey_challenge'
export const MAX_PASSKEYS_PER_USER = 10

export type PasskeyRp = {
  rpID: string
  expectedOrigin: string
  rpName: string
}

export type PasskeyRow = {
  credential_id: string
  user_id: string
  public_key: ArrayBuffer | Uint8Array
  counter: number
  transports: string | null
  device_type: string
  backed_up: number
  created_at: string
  last_used_at: string | null
}

export type PasskeyListItem = {
  id: string
  deviceType: string
  backedUp: boolean
  transports: string[]
  createdAt: string
  lastUsedAt: string | null
}

/** RP ID = host do FRONTEND_URL; expectedOrigin = FRONTEND_URL inteiro. */
export function passkeyRp(frontendUrl: string): PasskeyRp {
  const url = new URL(frontendUrl)
  return {
    rpID: url.hostname,
    expectedOrigin: frontendUrl,
    rpName: 'Palpitaê',
  }
}

function asUint8Array(value: ArrayBuffer | Uint8Array): Uint8Array<ArrayBuffer> {
  const bytes = value instanceof Uint8Array ? value : new Uint8Array(value)
  return new Uint8Array(bytes)
}

function parseTransports(raw: string | null): AuthenticatorTransport[] | undefined {
  if (!raw) return undefined
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return undefined
    return parsed.filter((item): item is string => typeof item === 'string') as AuthenticatorTransport[]
  } catch {
    return undefined
  }
}

export async function listPasskeysForUser(db: D1Database, userId: string): Promise<PasskeyListItem[]> {
  const { results } = await db
    .prepare(
      `SELECT credential_id, device_type, backed_up, transports, created_at, last_used_at
       FROM passkeys WHERE user_id = ? ORDER BY created_at DESC`,
    )
    .bind(userId)
    .all<{
      credential_id: string
      device_type: string
      backed_up: number
      transports: string | null
      created_at: string
      last_used_at: string | null
    }>()

  return (results ?? []).map((row) => ({
    id: row.credential_id,
    deviceType: row.device_type,
    backedUp: row.backed_up === 1,
    transports: parseTransports(row.transports) ?? [],
    createdAt: row.created_at,
    lastUsedAt: row.last_used_at,
  }))
}

export async function countPasskeysForUser(db: D1Database, userId: string): Promise<number> {
  const row = await db
    .prepare('SELECT COUNT(*) AS n FROM passkeys WHERE user_id = ?')
    .bind(userId)
    .first<{ n: number }>()
  return Number(row?.n ?? 0)
}

export async function findPasskey(
  db: D1Database,
  credentialId: string,
): Promise<PasskeyRow | null> {
  return db
    .prepare(
      `SELECT credential_id, user_id, public_key, counter, transports, device_type, backed_up, created_at, last_used_at
       FROM passkeys WHERE credential_id = ?`,
    )
    .bind(credentialId)
    .first<PasskeyRow>()
}

export async function deletePasskeyForUser(
  db: D1Database,
  userId: string,
  credentialId: string,
): Promise<boolean> {
  const result = await db
    .prepare('DELETE FROM passkeys WHERE credential_id = ? AND user_id = ?')
    .bind(credentialId, userId)
    .run()
  return Number(result.meta?.changes ?? 0) > 0
}

export async function buildRegistrationOptions(
  db: D1Database,
  user: { id: string; email: string; name?: string | null },
  rp: PasskeyRp,
) {
  const existing = await db
    .prepare('SELECT credential_id, transports FROM passkeys WHERE user_id = ?')
    .bind(user.id)
    .all<{ credential_id: string; transports: string | null }>()

  return generateRegistrationOptions({
    rpName: rp.rpName,
    rpID: rp.rpID,
    userName: user.email,
    userDisplayName: user.name?.trim() || user.email,
    userID: isoUint8Array.fromUTF8String(user.id),
    attestationType: 'none',
    excludeCredentials: (existing.results ?? []).map((row) => ({
      id: row.credential_id,
      transports: parseTransports(row.transports),
    })),
    authenticatorSelection: {
      residentKey: 'required',
      userVerification: 'preferred',
    },
  })
}

export async function buildLoginOptions(rp: PasskeyRp) {
  // allowCredentials vazio: exigência do Immediate UI mode no Chrome.
  return generateAuthenticationOptions({
    rpID: rp.rpID,
    allowCredentials: [],
    userVerification: 'preferred',
  })
}

export async function verifyAndStoreRegistration(
  db: D1Database,
  userId: string,
  response: RegistrationResponseJSON,
  expectedChallenge: string,
  rp: PasskeyRp,
): Promise<{ ok: true } | { ok: false; reason: 'invalid' | 'limit' | 'duplicate' }> {
  const count = await countPasskeysForUser(db, userId)
  if (count >= MAX_PASSKEYS_PER_USER) return { ok: false, reason: 'limit' }

  let verification
  try {
    verification = await verifyRegistrationResponse({
      response,
      expectedChallenge,
      expectedOrigin: rp.expectedOrigin,
      expectedRPID: rp.rpID,
      requireUserVerification: false,
    })
  } catch {
    return { ok: false, reason: 'invalid' }
  }

  if (!verification.verified || !verification.registrationInfo) {
    return { ok: false, reason: 'invalid' }
  }

  const { credential, credentialDeviceType, credentialBackedUp } = verification.registrationInfo
  const transports = response.response.transports ?? credential.transports

  try {
    const result = await db
      .prepare(
        `INSERT INTO passkeys (
           credential_id, user_id, public_key, counter, transports, device_type, backed_up
         ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        credential.id,
        userId,
        asUint8Array(credential.publicKey),
        credential.counter,
        transports ? JSON.stringify(transports) : null,
        credentialDeviceType,
        credentialBackedUp ? 1 : 0,
      )
      .run()
    if (Number(result.meta?.changes ?? 0) === 0) return { ok: false, reason: 'duplicate' }
  } catch {
    return { ok: false, reason: 'duplicate' }
  }

  return { ok: true }
}

export async function verifyLoginAssertion(
  db: D1Database,
  response: AuthenticationResponseJSON,
  expectedChallenge: string,
  rp: PasskeyRp,
): Promise<
  | { ok: true; userId: string; email: string }
  | { ok: false; reason: 'passkey_invalid' | 'user_missing' }
> {
  const passkey = await findPasskey(db, response.id)
  if (!passkey) return { ok: false, reason: 'passkey_invalid' }

  const user = await db
    .prepare('SELECT id, email FROM users WHERE id = ?')
    .bind(passkey.user_id)
    .first<{ id: string; email: string }>()
  if (!user) return { ok: false, reason: 'user_missing' }

  let verification
  try {
    verification = await verifyAuthenticationResponse({
      response,
      expectedChallenge,
      expectedOrigin: rp.expectedOrigin,
      expectedRPID: rp.rpID,
      requireUserVerification: false,
      credential: {
        id: passkey.credential_id,
        publicKey: asUint8Array(passkey.public_key),
        counter: passkey.counter,
        transports: parseTransports(passkey.transports),
      },
    })
  } catch {
    return { ok: false, reason: 'passkey_invalid' }
  }

  if (!verification.verified) return { ok: false, reason: 'passkey_invalid' }

  const { newCounter } = verification.authenticationInfo
  await db
    .prepare(
      `UPDATE passkeys
       SET counter = ?, last_used_at = datetime('now')
       WHERE credential_id = ?`,
    )
    .bind(newCounter, passkey.credential_id)
    .run()

  return { ok: true, userId: user.id, email: user.email }
}
