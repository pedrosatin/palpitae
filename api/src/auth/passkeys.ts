import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type AuthenticatorTransport,
  type RegistrationResponseJSON,
} from '@simplewebauthn/server'
import { isoBase64URL, isoUint8Array } from '@simplewebauthn/server/helpers'

export const PASSKEY_REGISTER_COOKIE = 'passkey_register'
export const PASSKEY_LOGIN_COOKIE = 'passkey_login'
export const MAX_PASSKEYS_PER_USER = 10
export const PASSKEY_CHALLENGE_TTL_SECONDS = 300

export type PasskeyRp = {
  rpID: string
  expectedOrigin: string
  rpName: string
}

export type PasskeyRow = {
  credential_id: string
  user_id: string
  public_key: ArrayBuffer | Uint8Array | number[]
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

export type ChallengePurpose = 'register' | 'login'

/** RP ID = host do FRONTEND_URL; expectedOrigin = FRONTEND_URL inteiro. */
export function passkeyRp(frontendUrl: string): PasskeyRp {
  const url = new URL(frontendUrl)
  return {
    rpID: url.hostname,
    expectedOrigin: frontendUrl,
    rpName: 'Palpitaê',
  }
}

function asUint8Array(value: ArrayBuffer | Uint8Array | number[]): Uint8Array<ArrayBuffer> {
  if (value instanceof Uint8Array) return new Uint8Array(value)
  if (Array.isArray(value)) return Uint8Array.from(value)
  return new Uint8Array(value)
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

function expectedUserHandle(userId: string): string {
  return isoBase64URL.fromBuffer(isoUint8Array.fromUTF8String(userId))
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

/** Grava o desafio no D1 e devolve o id para o cookie da cerimônia. */
export async function storeWebAuthnChallenge(
  db: D1Database,
  {
    purpose,
    challenge,
    userId = null,
    ttlSeconds = PASSKEY_CHALLENGE_TTL_SECONDS,
  }: {
    purpose: ChallengePurpose
    challenge: string
    userId?: string | null
    ttlSeconds?: number
  },
): Promise<string> {
  const now = Math.floor(Date.now() / 1000)
  await db.prepare('DELETE FROM webauthn_challenges WHERE expires_at < ?').bind(now).run()

  const id = crypto.randomUUID()
  await db
    .prepare(
      `INSERT INTO webauthn_challenges (id, purpose, user_id, challenge, expires_at)
       VALUES (?, ?, ?, ?, ?)`,
    )
    .bind(id, purpose, userId, challenge, now + ttlSeconds)
    .run()
  return id
}

/** Consome o desafio de forma atômica; null se id, purpose, dono ou prazo não baterem. */
export async function consumeWebAuthnChallenge(
  db: D1Database,
  {
    id,
    purpose,
    userId,
  }: {
    id: string
    purpose: ChallengePurpose
    userId?: string
  },
): Promise<string | null> {
  const now = Math.floor(Date.now() / 1000)
  const row =
    purpose === 'register'
      ? await db
          .prepare(
            `DELETE FROM webauthn_challenges
             WHERE id = ? AND purpose = ? AND expires_at > ? AND user_id = ?
             RETURNING challenge`,
          )
          .bind(id, purpose, now, userId ?? null)
          .first<{ challenge: string }>()
      : await db
          .prepare(
            `DELETE FROM webauthn_challenges
             WHERE id = ? AND purpose = ? AND expires_at > ?
             RETURNING challenge`,
          )
          .bind(id, purpose, now)
          .first<{ challenge: string }>()
  return row?.challenge ?? null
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
      userVerification: 'required',
    },
  })
}

/** allowCredentials vazio: exigência do Immediate UI mode no Chrome. */
export async function buildLoginOptions(rp: PasskeyRp) {
  return generateAuthenticationOptions({
    rpID: rp.rpID,
    allowCredentials: [],
    userVerification: 'required',
  })
}

export async function verifyAndStoreRegistration(
  db: D1Database,
  userId: string,
  response: RegistrationResponseJSON,
  expectedChallenge: string,
  rp: PasskeyRp,
): Promise<{ ok: true } | { ok: false; reason: 'invalid' | 'limit' | 'duplicate' }> {
  let verification
  try {
    verification = await verifyRegistrationResponse({
      response,
      expectedChallenge,
      expectedOrigin: rp.expectedOrigin,
      expectedRPID: rp.rpID,
      requireUserVerification: true,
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
         )
         SELECT ?, ?, ?, ?, ?, ?, ?
         WHERE (SELECT COUNT(*) FROM passkeys WHERE user_id = ?) < ?`,
      )
      .bind(
        credential.id,
        userId,
        asUint8Array(credential.publicKey),
        credential.counter,
        transports ? JSON.stringify(transports) : null,
        credentialDeviceType,
        credentialBackedUp ? 1 : 0,
        userId,
        MAX_PASSKEYS_PER_USER,
      )
      .run()
    if (Number(result.meta?.changes ?? 0) === 0) return { ok: false, reason: 'limit' }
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

  const userHandle = response.response.userHandle
  if (!userHandle || userHandle !== expectedUserHandle(passkey.user_id)) {
    return { ok: false, reason: 'passkey_invalid' }
  }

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
      requireUserVerification: true,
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
  const updated = await db
    .prepare(
      `UPDATE passkeys
       SET counter = ?, last_used_at = datetime('now')
       WHERE credential_id = ?
         AND user_id = ?
         AND public_key = ?
         AND counter = ?
         AND (counter < ? OR (counter = 0 AND ? = 0))`,
    )
    .bind(
      newCounter,
      passkey.credential_id,
      passkey.user_id,
      asUint8Array(passkey.public_key),
      passkey.counter,
      newCounter,
      newCounter,
    )
    .run()

  if (Number(updated.meta?.changes ?? 0) !== 1) {
    return { ok: false, reason: 'passkey_invalid' }
  }

  return { ok: true, userId: user.id, email: user.email }
}
