import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as passkeys from '../../lib/passkeys'
import PasskeyLoginButton from './PasskeyLoginButton'

vi.mock('../../analytics/ga', () => ({ trackEvent: vi.fn() }))
vi.mock('../../lib/passkeys', () => ({
  loginWithPasskey: vi.fn(),
  passkeysSupported: vi.fn(() => true),
}))

const mockLogin = vi.mocked(passkeys.loginWithPasskey)
const mockSupported = vi.mocked(passkeys.passkeysSupported)

describe('PasskeyLoginButton', () => {
  beforeEach(() => {
    mockLogin.mockReset()
    mockSupported.mockReturnValue(true)
  })

  it('esconde o botão sem PublicKeyCredential', () => {
    mockSupported.mockReturnValue(false)
    const { container } = render(
      <MemoryRouter>
        <PasskeyLoginButton completeSignIn={vi.fn()} />
      </MemoryRouter>,
    )
    expect(container).toBeEmptyDOMElement()
  })

  it('cancela em silêncio no NotAllowedError', async () => {
    mockLogin.mockResolvedValue('cancelled')
    const completeSignIn = vi.fn()
    render(
      <MemoryRouter>
        <PasskeyLoginButton completeSignIn={completeSignIn} />
      </MemoryRouter>,
    )

    await userEvent.click(screen.getByRole('button', { name: 'Entrar com passkey' }))
    await waitFor(() => expect(mockLogin).toHaveBeenCalled())
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(completeSignIn).not.toHaveBeenCalled()
  })

  it('mostra alerta em falha', async () => {
    mockLogin.mockResolvedValue('failed')
    render(
      <MemoryRouter>
        <PasskeyLoginButton completeSignIn={vi.fn()} />
      </MemoryRouter>,
    )

    await userEvent.click(screen.getByRole('button', { name: 'Entrar com passkey' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/Não foi possível entrar/i)
  })
})
