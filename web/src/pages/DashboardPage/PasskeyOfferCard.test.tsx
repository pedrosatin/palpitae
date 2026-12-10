import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as ga from '../../analytics/ga'
import * as passkeys from '../../lib/passkeys'
import { renderWithQuery } from '../../test-utils'
import PasskeyOfferCard from './PasskeyOfferCard'

vi.mock('../../analytics/ga', () => ({ trackEvent: vi.fn() }))
vi.mock('../../lib/passkeys', () => ({
  registerPasskey: vi.fn(),
}))

const mockTrackEvent = vi.mocked(ga.trackEvent)
const mockRegister = vi.mocked(passkeys.registerPasskey)

describe('PasskeyOfferCard', () => {
  beforeEach(() => {
    localStorage.clear()
    mockTrackEvent.mockClear()
    mockRegister.mockReset()
  })

  it('dispensa o cartão e grava done', async () => {
    localStorage.setItem('palpitae:passkey-offer', 'pending')
    const onDone = vi.fn()
    renderWithQuery(
      <MemoryRouter>
        <PasskeyOfferCard onDone={onDone} />
      </MemoryRouter>,
    )

    await userEvent.click(screen.getByRole('button', { name: 'Agora não' }))
    expect(onDone).toHaveBeenCalled()
    expect(localStorage.getItem('palpitae:passkey-offer')).toBe('done')
    expect(mockTrackEvent).toHaveBeenCalledWith('click_dashboard_dispensar_passkey')
  })

  it('cria a passkey e some', async () => {
    localStorage.setItem('palpitae:passkey-offer', 'pending')
    mockRegister.mockResolvedValue('ok')
    const onDone = vi.fn()
    renderWithQuery(
      <MemoryRouter>
        <PasskeyOfferCard onDone={onDone} />
      </MemoryRouter>,
    )

    await userEvent.click(screen.getByRole('button', { name: 'Criar passkey' }))
    await waitFor(() => expect(onDone).toHaveBeenCalled())
    expect(localStorage.getItem('palpitae:passkey-offer')).toBe('done')
    expect(mockTrackEvent).toHaveBeenCalledWith('passkey_created')
  })

  it('mantém o cartão ao cancelar a criação', async () => {
    localStorage.setItem('palpitae:passkey-offer', 'pending')
    mockRegister.mockResolvedValue('cancelled')
    const onDone = vi.fn()
    renderWithQuery(
      <MemoryRouter>
        <PasskeyOfferCard onDone={onDone} />
      </MemoryRouter>,
    )

    await userEvent.click(screen.getByRole('button', { name: 'Criar passkey' }))
    await waitFor(() => expect(mockRegister).toHaveBeenCalled())
    expect(onDone).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Criar passkey' })).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('mostra o limite no próprio cartão', async () => {
    mockRegister.mockResolvedValue('limit')
    const onDone = vi.fn()
    renderWithQuery(
      <MemoryRouter>
        <PasskeyOfferCard onDone={onDone} />
      </MemoryRouter>,
    )

    await userEvent.click(screen.getByRole('button', { name: 'Criar passkey' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/máximo de 10 passkeys/i)
    expect(onDone).not.toHaveBeenCalled()
  })
})
