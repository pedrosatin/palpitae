import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import * as ga from '../../analytics/ga'
import LoginPage from './LoginPage'

vi.mock('../../analytics/ga', () => ({ trackEvent: vi.fn() }))
const mockTrackEvent = vi.mocked(ga.trackEvent)

describe('LoginPage – analytics', () => {
  beforeEach(() => mockTrackEvent.mockClear())

  it('fires click_login_conheca when the preview link is clicked', async () => {
    render(
      <MemoryRouter>
        <LoginPage />
      </MemoryRouter>,
    )

    await userEvent.click(screen.getByRole('link', { name: /Conheça o Palpitae/i }))
    expect(mockTrackEvent).toHaveBeenCalledWith('click_login_conheca')
  })
})

describe('LoginPage – dados do Google', () => {
  beforeEach(() => sessionStorage.clear())

  function renderLogin() {
    return render(
      <MemoryRouter>
        <LoginPage />
      </MemoryRouter>,
    )
  }

  it('explica o requisito da conta Google e os dados recebidos antes do botão', () => {
    renderLogin()
    const notice = screen.getByText(/precisa de uma conta Google/)
    expect(notice).toHaveTextContent(
      'O Google envia ao Palpitae seu nome, e-mail, foto de perfil e o identificador da conta.',
    )
    expect(notice).toHaveTextContent('Nada é publicado na sua conta Google')
    expect(notice).toHaveTextContent(
      'seus palpites só aparecem para quem participa dos seus grupos',
    )
    const button = screen.getByRole('button', { name: 'Entrar com Google' })
    expect(notice.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('liga "Como usamos seus dados" para a política, antes do botão', () => {
    renderLogin()
    const link = screen.getByRole('link', { name: 'Como usamos seus dados' })
    expect(link).toHaveAttribute('href', '/privacidade')
    const button = screen.getByRole('button', { name: 'Entrar com Google' })
    expect(link.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('oferece só o login com Google', () => {
    renderLogin()
    expect(screen.getAllByRole('button')).toHaveLength(1)
  })
})

describe('LoginPage – avisos', () => {
  beforeEach(() => sessionStorage.clear())

  function renderLogin() {
    return render(
      <MemoryRouter>
        <LoginPage />
      </MemoryRouter>,
    )
  }

  it('mostra o aviso de sessão expirada uma vez', () => {
    sessionStorage.setItem('palpitae:session-expired', '1')
    const { unmount } = renderLogin()
    expect(screen.getByRole('alert')).toHaveTextContent('Sua sessão expirou')
    unmount()

    renderLogin()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('avisa, uma vez, que o servidor não confirmou o fim da sessão', () => {
    sessionStorage.setItem('palpitae:logout-unconfirmed', '1')
    const { unmount } = renderLogin()
    const alert = screen.getByRole('alert')
    expect(alert).toHaveTextContent('Não conseguimos confirmar no servidor')
    expect(alert).toHaveTextContent('Sair de todos os dispositivos')
    expect(alert).not.toHaveTextContent('Sua sessão expirou')
    unmount()

    renderLogin()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})
