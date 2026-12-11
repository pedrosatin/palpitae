import { encodeCBOR } from '@levischuck/tiny-cbor'
import { isoBase64URL } from '@simplewebauthn/server/helpers'
import type {
  AuthenticationResponseJSON,
  RegistrationResponseJSON,
} from '@simplewebauthn/server'

function concat(...parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((n, part) => n + part.length, 0))
  let offset = 0
  for (const part of parts) {
    out.set(part, offset)
    offset += part.length
  }
  return out
}

function p1363ToDer(sig: Uint8Array): Uint8Array<ArrayBuffer> {
  const encodeInt = (bytes: Uint8Array) => {
    let i = 0
    while (i < bytes.length - 1 && bytes[i] === 0) i++
    let value = bytes.subarray(i)
    if (value[0]! & 0x80) value = concat(new Uint8Array([0]), value)
    return concat(new Uint8Array([0x02, value.length]), value)
  }
  const body = concat(encodeInt(sig.subarray(0, 32)), encodeInt(sig.subarray(32)))
  return concat(new Uint8Array([0x30, body.length]), body)
}

const FLAG_UP = 0x01
const FLAG_UV = 0x04
const FLAG_AT = 0x40

export type SoftAuthenticator = {
  register(input: {
    challenge: string
    origin: string
    userVerification?: boolean
  }): Promise<RegistrationResponseJSON>
  assert(input: {
    challenge: string
    origin: string
    userHandle?: string
    userVerification?: boolean
    counter?: number
  }): Promise<AuthenticationResponseJSON>
  credentialId: string
}

/** Autenticador virtual ECDSA P-256 para testes contra @simplewebauthn/server. */
export async function createSoftAuthenticator(rpID: string): Promise<SoftAuthenticator> {
  const key = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
    'sign',
    'verify',
  ])
  const rawPub = new Uint8Array(await crypto.subtle.exportKey('raw', key.publicKey))
  const coseKey = new Map<number, number | Uint8Array>([
    [1, 2],
    [3, -7],
    [-1, 1],
    [-2, rawPub.subarray(1, 33)],
    [-3, rawPub.subarray(33, 65)],
  ])
  const publicKeyCose = new Uint8Array(encodeCBOR(coseKey))
  const credId = crypto.getRandomValues(new Uint8Array(16))
  const rpIdHash = new Uint8Array(
    await crypto.subtle.digest('SHA-256', new TextEncoder().encode(rpID)),
  )
  let nextCounter = 0

  const buildAuthData = (flags: number, includeAttested: boolean, counter: number) => {
    const counterBytes = new Uint8Array(4)
    new DataView(counterBytes.buffer).setUint32(0, counter, false)
    if (!includeAttested) return concat(rpIdHash, new Uint8Array([flags]), counterBytes)
    const idLen = new Uint8Array(2)
    new DataView(idLen.buffer).setUint16(0, credId.length, false)
    return concat(
      rpIdHash,
      new Uint8Array([flags]),
      counterBytes,
      new Uint8Array(16),
      idLen,
      credId,
      publicKeyCose,
    )
  }

  const flagsFor = (userVerification: boolean, attested: boolean) => {
    let flags = FLAG_UP
    if (userVerification) flags |= FLAG_UV
    if (attested) flags |= FLAG_AT
    return flags
  }

  return {
    credentialId: isoBase64URL.fromBuffer(credId),
    async register({ challenge, origin, userVerification = true }) {
      const clientDataJSON = new TextEncoder().encode(
        JSON.stringify({ type: 'webauthn.create', challenge, origin, crossOrigin: false }),
      )
      const counter = nextCounter++
      const authenticatorData = buildAuthData(flagsFor(userVerification, true), true, counter)
      const attestationObject = new Uint8Array(
        encodeCBOR(
          new Map<string, unknown>([
            ['fmt', 'none'],
            ['attStmt', new Map()],
            ['authData', authenticatorData],
          ]) as Map<never, never>,
        ),
      )
      return {
        id: isoBase64URL.fromBuffer(credId),
        rawId: isoBase64URL.fromBuffer(credId),
        type: 'public-key',
        response: {
          clientDataJSON: isoBase64URL.fromBuffer(clientDataJSON),
          attestationObject: isoBase64URL.fromBuffer(attestationObject),
          transports: ['internal'],
        },
        clientExtensionResults: {},
      }
    },
    async assert({ challenge, origin, userHandle, userVerification = true, counter }) {
      const clientDataJSON = new TextEncoder().encode(
        JSON.stringify({ type: 'webauthn.get', challenge, origin, crossOrigin: false }),
      )
      const counterValue = counter ?? nextCounter++
      const authenticatorData = buildAuthData(
        flagsFor(userVerification, false),
        false,
        counterValue,
      )
      const clientHash = new Uint8Array(await crypto.subtle.digest('SHA-256', clientDataJSON))
      const toSign = concat(authenticatorData, clientHash)
      const signature = new Uint8Array(
        await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key.privateKey, toSign),
      )
      return {
        id: isoBase64URL.fromBuffer(credId),
        rawId: isoBase64URL.fromBuffer(credId),
        type: 'public-key',
        response: {
          clientDataJSON: isoBase64URL.fromBuffer(clientDataJSON),
          authenticatorData: isoBase64URL.fromBuffer(authenticatorData),
          signature: isoBase64URL.fromBuffer(p1363ToDer(signature)),
          userHandle: userHandle
            ? isoBase64URL.fromBuffer(new TextEncoder().encode(userHandle))
            : undefined,
        },
        clientExtensionResults: {},
      }
    },
  }
}
