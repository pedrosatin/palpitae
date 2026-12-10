import { beforeEach, describe, expect, it, vi } from 'vitest'
import { config } from '../config'
import {
  supportsImmediateGet,
  tryImmediatePasskeyLogin,
} from './passkeys'

const startAuthentication = vi.fn()

vi.mock('@simplewebauthn/browser', () => ({
  startAuthentication: (...args: unknown[]) => startAuthentication(...args),
  startRegistration: vi.fn(),
}))

describe('passkeys helpers', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    startAuthentication.mockReset()
    Object.assign(config as { apiUrl: string }, { apiUrl: 'http://localhost:8787' })
    Reflect.deleteProperty(globalThis, 'PublicKeyCredential')
  })

  it('supportsImmediateGet é falso sem a API do Chrome', async () => {
    expect(await supportsImmediateGet()).toBe(false)
  })

  it('supportsImmediateGet lê immediateGet das capabilities', async () => {
    Object.defineProperty(globalThis, 'PublicKeyCredential', {
      configurable: true,
      value: {
        getClientCapabilities: vi.fn().mockResolvedValue({ immediateGet: true }),
      },
    })
    expect(await supportsImmediateGet()).toBe(true)
  })

  it('tryImmediatePasskeyLogin cai no fallback sem immediateGet', async () => {
    expect(await tryImmediatePasskeyLogin()).toBe('fallback')
    expect(startAuthentication).not.toHaveBeenCalled()
  })

  it('tryImmediatePasskeyLogin devolve ok quando a cerimônia e o verify passam', async () => {
    Object.defineProperty(globalThis, 'PublicKeyCredential', {
      configurable: true,
      value: {
        getClientCapabilities: vi.fn().mockResolvedValue({ immediateGet: true }),
      },
    })
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input)
      if (url.endsWith('/auth/passkeys/login/options')) {
        return new Response(JSON.stringify({ challenge: 'abc', allowCredentials: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      if (url.endsWith('/auth/passkeys/login/verify') && init?.method === 'POST') {
        return new Response(JSON.stringify({ ok: true }), { status: 200 })
      }
      return new Response('{}', { status: 404 })
    })
    startAuthentication.mockResolvedValue({ id: 'cred' })

    expect(await tryImmediatePasskeyLogin()).toBe('ok')
    expect(startAuthentication).toHaveBeenCalledWith(
      expect.objectContaining({
        optionsJSON: expect.objectContaining({ challenge: 'abc' }),
        overrideGetOptions: expect.any(Function),
      }),
    )
    const override = startAuthentication.mock.calls[0][0].overrideGetOptions as (
      opts: CredentialRequestOptions,
    ) => CredentialRequestOptions & { uiMode?: string }
    expect(override({ publicKey: {} as PublicKeyCredentialRequestOptions }).uiMode).toBe(
      'immediate',
    )
    expect(fetchSpy).toHaveBeenCalled()
  })

  it('tryImmediatePasskeyLogin cai no fallback em NotAllowedError', async () => {
    Object.defineProperty(globalThis, 'PublicKeyCredential', {
      configurable: true,
      value: {
        getClientCapabilities: vi.fn().mockResolvedValue({ immediateGet: true }),
      },
    })
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ challenge: 'abc', allowCredentials: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    )
    startAuthentication.mockRejectedValue(new DOMException('denied', 'NotAllowedError'))

    expect(await tryImmediatePasskeyLogin()).toBe('fallback')
  })
})
