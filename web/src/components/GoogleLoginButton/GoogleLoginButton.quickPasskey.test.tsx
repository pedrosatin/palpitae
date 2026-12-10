import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as ga from '../../analytics/ga'
import * as passkeys from '../../lib/passkeys'
import GoogleLoginButton from './GoogleLoginButton'

vi.mock('../../analytics/ga', () => ({ trackEvent: vi.fn() }))
vi.mock('../../lib/passkeys', () => ({
  tryImmediatePasskeyLogin: vi.fn(),
  prefetchImmediateLoginOptions: vi.fn(),
}))

const mockTrackEvent = vi.mocked(ga.trackEvent)
const mockTryImmediate = vi.mocked(passkeys.tryImmediatePasskeyLogin)
const mockPrefetch = vi.mocked(passkeys.prefetchImmediateLoginOptions)

describe('GoogleLoginButton quick passkey', () => {
  beforeEach(() => {
    mockTrackEvent.mockClear()
    mockTryImmediate.mockReset()
    mockPrefetch.mockClear()
    sessionStorage.clear()
    Object.defineProperty(window, 'location', {
      writable: true,
      value: { href: '', pathname: '/convite/ABCD', search: '' },
    })
  })

  it('com immediateGet/NotAllowedError segue para o Google sem UI extra', async () => {
    mockTryImmediate.mockResolvedValue('fallback')
    const completeSignIn = vi.fn()
    render(<GoogleLoginButton quickPasskey completeSignIn={completeSignIn} />)

    await userEvent.click(screen.getByRole('button', { name: 'Entrar com Google' }))

    await waitFor(() => expect(window.location.href).toContain('/auth/google'))
    expect(completeSignIn).not.toHaveBeenCalled()
    expect(mockTrackEvent).toHaveBeenCalledWith('passkey_quick_signin', { result: 'fallback' })
    expect(mockTrackEvent).toHaveBeenCalledWith('click_login_google')
  })

  it('com sucesso da passkey não navega para /auth/google', async () => {
    mockTryImmediate.mockResolvedValue('ok')
    const completeSignIn = vi.fn().mockResolvedValue(undefined)
    render(<GoogleLoginButton quickPasskey completeSignIn={completeSignIn} />)

    await userEvent.click(screen.getByRole('button', { name: 'Entrar com Google' }))

    await waitFor(() => expect(completeSignIn).toHaveBeenCalled())
    expect(window.location.href).toBe('')
    expect(completeSignIn).toHaveBeenCalledWith('', expect.any(Function))
    expect(sessionStorage.getItem('palpitae:login-pendente')).toBe('passkey')
    expect(mockTrackEvent).toHaveBeenCalledWith('passkey_quick_signin', { result: 'success' })
    expect(mockTrackEvent).not.toHaveBeenCalledWith('click_login_google')
  })

  it('só pré-busca as opções quando a pessoa aponta para o botão, nunca ao montar', async () => {
    render(<GoogleLoginButton quickPasskey completeSignIn={vi.fn()} />)
    expect(mockPrefetch).not.toHaveBeenCalled()

    await userEvent.hover(screen.getByRole('button', { name: 'Entrar com Google' }))
    expect(mockPrefetch).toHaveBeenCalled()
  })
})
