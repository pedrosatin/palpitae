import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Link, MemoryRouter, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../../App'
import { buildApiUrl } from '../../config'
import { oneTapAutoSelectAllowed } from '../../lib/oneTapPreference'

vi.mock('../../pages/DashboardPage', () => ({
  default: ({ onLogout }: { onLogout: () => void }) => <button onClick={onLogout}>Sair</button>,
}))
vi.mock('../../pages/LandingPage', () => ({
  default: () => <Link to="/entrar">Entrar</Link>,
}))

function LocationProbe() {
  const { pathname, search } = useLocation()
  return <span data-testid="location">{pathname + search}</span>
}

function open(path = '/entrar') {
  render(
    <MemoryRouter initialEntries={[path]}>
      <App />
      <LocationProbe />
    </MemoryRouter>,
  )
}

describe('GoogleOneTap', () => {
  const fetchMock = vi.fn()
  const initialize = vi.fn<NonNullable<typeof window.google>['accounts']['id']['initialize']>()
  const prompt = vi.fn()
  const cancel = vi.fn()
  const user = { id: '1', email: 'user@example.com' }
  const clientId = 'gis-client-id'
  const nonce = 'test-nonce'
  const originalCredentials = Object.getOwnPropertyDescriptor(navigator, 'credentials')

  beforeEach(() => {
    vi.resetAllMocks()
    vi.stubGlobal('fetch', fetchMock)
    vi.stubGlobal('IdentityCredential', function IdentityCredential() {})
    vi.stubGlobal('google', { accounts: { id: { initialize, prompt, cancel } } })
    localStorage.clear()
    sessionStorage.clear()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    if (originalCredentials) Object.defineProperty(navigator, 'credentials', originalCredentials)
    else Reflect.deleteProperty(navigator, 'credentials')
    localStorage.clear()
    sessionStorage.clear()
  })

  function respondAsVisitor() {
    fetchMock
      .mockResolvedValueOnce(Response.json({ authenticated: false }))
      .mockResolvedValueOnce(Response.json({ clientId, nonce }))
  }

  async function submitCredential() {
    await waitFor(() => expect(prompt).toHaveBeenCalled())
    await act(async () => {
      initialize.mock.lastCall![0].callback({ credential: 'gis-token' })
    })
  }

  it('não inicia nem carrega o GIS para quem já tem sessão', async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ user }))
    open()
    await screen.findByRole('button', { name: 'Sair' })
    expect(initialize).not.toHaveBeenCalled()
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('mantém o aviso do navegador embutido sem iniciar o GIS', async () => {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 Instagram/321.0')
    respondAsVisitor()
    open()
    await screen.findByRole('button', { name: 'Copiar link' })
    expect(initialize).not.toHaveBeenCalled()
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('envia a credencial com a origem, confirma a sessão e navega com a query', async () => {
    respondAsVisitor()
    fetchMock
      .mockResolvedValueOnce(Response.json({ ok: true }))
      .mockResolvedValueOnce(Response.json({ user }))
    open('/entrar?from=guia_planilha-de-bolao')
    await submitCredential()
    await screen.findByRole('button', { name: 'Sair' })
    expect(screen.getByTestId('location')).toHaveTextContent(/^\/\?from=guia_planilha-de-bolao$/)
    expect(initialize).toHaveBeenCalledWith(
      expect.objectContaining({
        client_id: clientId,
        nonce,
        auto_select: true,
        context: 'signin',
        cancel_on_tap_outside: true,
        itp_support: false,
      }),
    )
    expect(fetchMock).toHaveBeenNthCalledWith(3, buildApiUrl('/auth/google/one-tap'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ credential: 'gis-token', origem: 'guia_planilha-de-bolao' }),
    })
    expect(fetchMock).toHaveBeenNthCalledWith(4, buildApiUrl('/auth/me'), {
      credentials: 'include',
    })
  })

  it('mostra o aviso de e-mail em conflito e mantém o botão de login', async () => {
    respondAsVisitor()
    fetchMock.mockResolvedValueOnce(Response.json({ error: 'email_conflict' }, { status: 409 }))
    open()
    await submitCredential()
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Já existe uma conta com este e-mail',
    )
    expect(screen.getByRole('button', { name: 'Entrar com Google' })).toBeVisible()
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })

  it('depois de uma recusa, abre um novo prompt uma vez, com nonce novo e sem seleção automática', async () => {
    respondAsVisitor()
    fetchMock
      .mockResolvedValueOnce(Response.json({ error: 'onetap_invalid' }, { status: 401 }))
      .mockResolvedValueOnce(Response.json({ clientId, nonce: 'second-nonce' }))
      .mockResolvedValueOnce(Response.json({ error: 'onetap_invalid' }, { status: 401 }))
    open()
    await submitCredential()
    await waitFor(() => expect(initialize).toHaveBeenCalledTimes(2))
    expect(initialize).toHaveBeenLastCalledWith(
      expect.objectContaining({ nonce: 'second-nonce', auto_select: false }),
    )
    await submitCredential()
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(5))
    expect(initialize).toHaveBeenCalledTimes(2)
    expect(screen.getByRole('button', { name: 'Entrar com Google' })).toBeVisible()
  })

  it('desliga a seleção automática na saída até o próximo login confirmado', async () => {
    const preventSilentAccess = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'credentials', {
      configurable: true,
      value: { preventSilentAccess },
    })
    fetchMock
      .mockResolvedValueOnce(Response.json({ user }))
      .mockResolvedValueOnce(Response.json({ ok: true }))
      .mockResolvedValueOnce(Response.json({ clientId, nonce }))
      .mockResolvedValueOnce(Response.json({ ok: true }))
      .mockResolvedValueOnce(Response.json({ user }))
    open('/')
    const browser = userEvent.setup()
    await browser.click(await screen.findByRole('button', { name: 'Sair' }))
    expect(preventSilentAccess).toHaveBeenCalledOnce()
    expect(oneTapAutoSelectAllowed()).toBe(false)
    await browser.click(await screen.findByRole('link', { name: 'Entrar' }))
    await submitCredential()
    expect(initialize).toHaveBeenCalledWith(expect.objectContaining({ auto_select: false }))
    await screen.findByRole('button', { name: 'Sair' })
    expect(oneTapAutoSelectAllowed()).toBe(true)
  })
})
