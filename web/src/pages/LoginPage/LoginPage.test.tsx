import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import * as ga from '../../analytics/ga'
import LoginPage from './LoginPage'
import PublicGoogleLogin from '../../components/PublicEntry/PublicGoogleLogin'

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

  it('oferece login com Google e com passkey', () => {
    Object.defineProperty(globalThis, 'PublicKeyCredential', {
      configurable: true,
      value: function PublicKeyCredential() {},
    })
    renderLogin()
    expect(screen.getByRole('button', { name: 'Entrar com Google' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Entrar com passkey' })).toBeInTheDocument()
    Reflect.deleteProperty(globalThis, 'PublicKeyCredential')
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

describe('LoginPage em navegador embutido', () => {
  it.each([
    'Mozilla/5.0 WhatsApp/2.26',
    'Mozilla/5.0 Instagram 321.0',
    'Mozilla/5.0 [FB_IAB/FB4A;FBAV/321.0;]',
    'Mozilla/5.0 [FBAN/MessengerForiOS;]',
    'Mozilla/5.0 (Linux; Android 15; Pixel 8; wv) Chrome/138.0',
  ])('mostra o link absoluto para reabrir a página fora de %s', (userAgent) => {
    const agent = vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(userAgent)
    try {
      render(
        <MemoryRouter initialEntries={['/entrar?convite=ABCD-EF23']}>
          <LoginPage />
        </MemoryRouter>,
      )

      expect(screen.getByText(/escolha “Abrir no navegador”/)).toBeInTheDocument()
      expect(
        screen.getByText(`${window.location.origin}/entrar?convite=ABCD-EF23`),
      ).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Copiar link' })).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Entrar com Google' })).not.toBeInTheDocument()
    } finally {
      agent.mockRestore()
    }
  })

  it('no Android, abre o navegador do sistema por intent sem perder o destino', () => {
    const agent = vi
      .spyOn(navigator, 'userAgent', 'get')
      .mockReturnValue('Mozilla/5.0 (Linux; Android 15; Pixel 8; wv) Chrome/138.0 WhatsApp/2.26')
    try {
      render(
        <MemoryRouter initialEntries={['/convite/ABCD-EF23']}>
          <PublicGoogleLogin label="Entrar com Google" />
        </MemoryRouter>,
      )
      const href = screen.getByRole('link', { name: 'Abrir no navegador' }).getAttribute('href')
      expect(href).toMatch(/^intent:\/\/[^/]+\/convite\/ABCD-EF23#Intent;scheme=https;/)
      expect(href).toContain(encodeURIComponent(`${window.location.origin}/convite/ABCD-EF23`))
    } finally {
      agent.mockRestore()
    }
  })

  it('copia o link absoluto e avisa', async () => {
    const agent = vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 Instagram 321.0')
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    try {
      render(
        <MemoryRouter initialEntries={['/convite/ABCD-EF23']}>
          <PublicGoogleLogin label="Entrar com Google" />
        </MemoryRouter>,
      )
      expect(screen.queryByRole('link', { name: 'Abrir no navegador' })).not.toBeInTheDocument()
      await userEvent.click(screen.getByRole('button', { name: 'Copiar link' }))
      expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/convite/ABCD-EF23`)
      expect(screen.getByRole('status')).toHaveTextContent('Link copiado')
    } finally {
      agent.mockRestore()
    }
  })

  it('avisa quando não consegue copiar, sem quebrar a tela', async () => {
    const agent = vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 WhatsApp/2.26')
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: vi.fn().mockRejectedValue(new Error('negado')) },
      configurable: true,
    })
    try {
      render(
        <MemoryRouter initialEntries={['/entrar?convite=ABCD-EF23#topo']}>
          <PublicGoogleLogin label="Entrar com Google" />
        </MemoryRouter>,
      )
      await userEvent.click(screen.getByRole('button', { name: 'Copiar link' }))
      expect(screen.getByRole('status')).toHaveTextContent('Não deu para copiar')
    } finally {
      agent.mockRestore()
    }
  })

  it('no Android, o intent leva a busca da rota e deixa o fragmento de fora', () => {
    const agent = vi
      .spyOn(navigator, 'userAgent', 'get')
      .mockReturnValue('Mozilla/5.0 (Linux; Android 15; Pixel 8; wv) Chrome/138.0')
    try {
      render(
        <MemoryRouter initialEntries={['/entrar?convite=ABCD-EF23#topo']}>
          <PublicGoogleLogin label="Entrar com Google" />
        </MemoryRouter>,
      )
      const href = screen.getByRole('link', { name: 'Abrir no navegador' }).getAttribute('href') ?? ''
      expect(href).toMatch(/^intent:\/\/[^/]+\/entrar\?convite=ABCD-EF23#Intent;/)
      expect(href.split('#')).toHaveLength(2)
    } finally {
      agent.mockRestore()
    }
  })

  it.each([
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0 Mobile/15E148 Safari/604.1',
    'Mozilla/5.0 (Linux; Android 15; SM-S921B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/27.0 Chrome/125.0 Mobile Safari/537.36',
    'Mozilla/5.0 (Android 15; Mobile; rv:133.0) Gecko/133.0 Firefox/133.0',
  ])('mantém o botão do Google em navegador comum (%s)', (userAgent) => {
    const agent = vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(userAgent)
    try {
      render(
        <MemoryRouter>
          <LoginPage />
        </MemoryRouter>,
      )
      expect(screen.getByRole('button', { name: 'Entrar com Google' })).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Copiar link' })).not.toBeInTheDocument()
    } finally {
      agent.mockRestore()
    }
  })

  it('mantém o botão no Chrome para Android sem o marcador de WebView', () => {
    const agent = vi
      .spyOn(navigator, 'userAgent', 'get')
      .mockReturnValue('Mozilla/5.0 (Linux; Android 15; Pixel 8) Chrome/138.0 Mobile Safari/537.36')
    try {
      render(
        <MemoryRouter>
          <LoginPage />
        </MemoryRouter>,
      )
      expect(screen.getByRole('button', { name: 'Entrar com Google' })).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Copiar link' })).not.toBeInTheDocument()
    } finally {
      agent.mockRestore()
    }
  })
})
