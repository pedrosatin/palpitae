import { beforeEach, describe, expect, it, vi } from 'vitest'
import { config } from '../config'
import {
  __resetPasskeyPrefetchForTests,
  prefetchImmediateLoginOptions,
  registerPasskey,
  supportsImmediateGet,
  tryImmediatePasskeyLogin,
  userHandleFromUserId,
} from './passkeys'

const startAuthentication = vi.fn()
const startRegistration = vi.fn()

vi.mock('@simplewebauthn/browser', async () => {
  const actual = await vi.importActual<typeof import('@simplewebauthn/browser')>(
    '@simplewebauthn/browser',
  )
  return {
    ...actual,
    startAuthentication: (...args: unknown[]) => startAuthentication(...args),
    startRegistration: (...args: unknown[]) => startRegistration(...args),
  }
})

describe('passkeys helpers', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    startAuthentication.mockReset()
    startRegistration.mockReset()
    __resetPasskeyPrefetchForTests()
    Object.assign(config as { apiUrl: string }, { apiUrl: 'http://localhost:8787' })
    Reflect.deleteProperty(globalThis, 'PublicKeyCredential')
    Reflect.deleteProperty(globalThis, 'google')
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

  it('userHandleFromUserId codifica o id como a API', () => {
    expect(userHandleFromUserId('user-1')).toBe('dXNlci0x')
  })

  it('tryImmediatePasskeyLogin cai no fallback sem immediateGet', async () => {
    expect(await tryImmediatePasskeyLogin()).toBe('fallback')
    expect(startAuthentication).not.toHaveBeenCalled()
  })

  it('pré-busca não chama a API em navegador sem immediateGet', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    Object.defineProperty(globalThis, 'PublicKeyCredential', {
      configurable: true,
      value: { getClientCapabilities: vi.fn().mockResolvedValue({ immediateGet: false }) },
    })
    prefetchImmediateLoginOptions()
    await vi.waitFor(async () => expect(await supportsImmediateGet()).toBe(false))
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('tryImmediatePasskeyLogin usa opções pré-buscadas e cancela o One Tap', async () => {
    const cancel = vi.fn()
    Object.defineProperty(globalThis, 'google', {
      configurable: true,
      value: { accounts: { id: { cancel } } },
    })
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

    prefetchImmediateLoginOptions()
    await vi.waitFor(() =>
      expect(fetchSpy).toHaveBeenCalledWith(
        expect.stringContaining('/auth/passkeys/login/options'),
        expect.any(Object),
      ),
    )
    const optionsCallsBeforeClick = fetchSpy.mock.calls.filter((call) =>
      String(call[0]).endsWith('/auth/passkeys/login/options'),
    ).length

    expect(await tryImmediatePasskeyLogin()).toBe('ok')
    expect(cancel).toHaveBeenCalled()
    expect(startAuthentication).toHaveBeenCalledWith(
      expect.objectContaining({
        optionsJSON: expect.objectContaining({ challenge: 'abc' }),
        overrideGetOptions: expect.any(Function),
      }),
    )
    const optionsCallsAfterClick = fetchSpy.mock.calls.filter((call) =>
      String(call[0]).endsWith('/auth/passkeys/login/options'),
    ).length
    expect(optionsCallsAfterClick).toBeGreaterThanOrEqual(optionsCallsBeforeClick)
    const override = startAuthentication.mock.calls[0][0].overrideGetOptions as (
      opts: CredentialRequestOptions,
    ) => CredentialRequestOptions & { uiMode?: string }
    expect(override({ publicKey: {} as PublicKeyCredentialRequestOptions }).uiMode).toBe(
      'immediate',
    )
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

  it('tryImmediatePasskeyLogin sinaliza credencial desconhecida no 401', async () => {
    const signalUnknownCredential = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(globalThis, 'PublicKeyCredential', {
      configurable: true,
      value: {
        getClientCapabilities: vi.fn().mockResolvedValue({ immediateGet: true }),
        signalUnknownCredential,
      },
    })
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input)
      if (url.endsWith('/auth/passkeys/login/options')) {
        return new Response(JSON.stringify({ challenge: 'abc', allowCredentials: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      if (url.endsWith('/auth/passkeys/login/verify') && init?.method === 'POST') {
        return new Response(JSON.stringify({ error: 'passkey_invalid' }), { status: 401 })
      }
      return new Response('{}', { status: 404 })
    })
    startAuthentication.mockResolvedValue({ id: 'cred-unknown' })

    expect(await tryImmediatePasskeyLogin()).toBe('fallback')
    await vi.waitFor(() =>
      expect(signalUnknownCredential).toHaveBeenCalledWith({
        rpId: window.location.hostname,
        credentialId: 'cred-unknown',
      }),
    )
  })

  it('registerPasskey só marca reauth no erro passkey_reauth_required', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ error: 'forbidden' }), { status: 403 }),
    )
    expect(await registerPasskey()).toBe('invalid')

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ error: 'passkey_reauth_required' }), { status: 403 }),
    )
    expect(await registerPasskey()).toBe('reauth')
  })

  it('registerPasskey devolve duplicate em InvalidStateError', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ challenge: 'abc', user: { id: 'x' } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    )
    startRegistration.mockRejectedValue(new DOMException('exists', 'InvalidStateError'))
    expect(await registerPasskey()).toBe('duplicate')
  })

  it('registerPasskey devolve cancelled em NotAllowedError', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ challenge: 'abc', user: { id: 'x' } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    )
    startRegistration.mockRejectedValue(new DOMException('denied', 'NotAllowedError'))
    expect(await registerPasskey()).toBe('cancelled')
  })
})
