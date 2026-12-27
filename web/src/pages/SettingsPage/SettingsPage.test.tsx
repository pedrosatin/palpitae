import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as ga from '../../analytics/ga'
import { config } from '../../config'
import * as passkeys from '../../lib/passkeys'
import { renderWithQuery } from '../../test-utils'
import SettingsPage from './SettingsPage'

vi.mock('../../analytics/ga', () => ({ trackEvent: vi.fn() }))
vi.mock('../../lib/passkeys', () => ({
  listPasskeys: vi.fn(),
  registerPasskey: vi.fn(),
  deletePasskey: vi.fn(),
  signalAllAcceptedCredentials: vi.fn(),
}))
const mockTrackEvent = vi.mocked(ga.trackEvent)
const mockListPasskeys = vi.mocked(passkeys.listPasskeys)
const mockRegisterPasskey = vi.mocked(passkeys.registerPasskey)
const mockDeletePasskey = vi.mocked(passkeys.deletePasskey)
const mockSignalAll = vi.mocked(passkeys.signalAllAcceptedCredentials)

const user = { id: 'u1', email: 'user@example.com' }

function mockResponse(body: unknown, ok = true) {
  return { ok, json: async () => body } as Response
}

function renderPage(onLogoutAll = vi.fn()) {
  return renderWithQuery(
    <MemoryRouter>
      <SettingsPage user={user} onLogout={vi.fn()} onLogoutAll={onLogoutAll} />
    </MemoryRouter>,
  )
}

function mockStatus(status: number) {
  return { ok: status >= 200 && status < 300, status, json: async () => ({}) } as Response
}

const isLogoutAll = (call: unknown[]) =>
  String(call[0]).endsWith('/auth/logout-all') && (call[1] as RequestInit)?.method === 'POST'

describe('SettingsPage', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    localStorage.clear()
    document.documentElement.removeAttribute('data-theme')
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      configurable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: false,
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    })
    Object.assign(config as { apiUrl: string; authUrl: string }, {
      apiUrl: 'http://localhost:8787',
      authUrl: 'http://localhost:8787',
    })
    mockListPasskeys.mockResolvedValue([])
  })

  it('loads the current preference and reflects it in the toggle', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(mockResponse({ round_reminders: true }))

    renderPage()

    const toggle = await screen.findByRole('checkbox')
    await waitFor(() => expect(toggle).toBeChecked())
  })

  it('troca o tema no seletor e registra o evento', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(mockResponse({ round_reminders: true }))
    localStorage.clear()

    renderPage()

    const light = await screen.findByRole('radio', { name: 'Claro' })
    await userEvent.click(light)

    expect(document.documentElement.getAttribute('data-theme')).toBe('light')
    expect(localStorage.getItem('palpitae:tema')).toBe('light')
    expect(mockTrackEvent).toHaveBeenCalledWith('click_settings_tema', { theme: 'light' })
  })

  it('shows the toggle off when the user is unsubscribed', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(mockResponse({ round_reminders: false }))

    renderPage()

    const toggle = await screen.findByRole('checkbox')
    await waitFor(() => expect(toggle).not.toBeChecked())
  })

  it('descreve a regra real do lembrete, com o horário de envio', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(mockResponse({ round_reminders: true }))

    renderPage()

    expect(await screen.findByText('Lembretes de palpite')).toBeInTheDocument()
    expect(screen.getByText('E-mail às 7h nos dias com jogo sem palpite.')).toBeInTheDocument()
    expect(screen.queryByText(/dia anterior/i)).not.toBeInTheDocument()
  })

  it('repete a regra no modal ao ativar os lembretes', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(mockResponse({ round_reminders: false }))

    renderPage()

    const toggle = await screen.findByRole('checkbox')
    await waitFor(() => expect(toggle).not.toBeChecked())
    await userEvent.click(toggle)

    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText(/às 7h, horário de Brasília/)).toBeInTheDocument()
  })

  it('opens a confirmation modal when the toggle is clicked and tracks the intent', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(mockResponse({ round_reminders: true }))

    renderPage()

    const toggle = await screen.findByRole('checkbox')
    await waitFor(() => expect(toggle).toBeChecked())

    await userEvent.click(toggle)

    expect(await screen.findByRole('dialog')).toBeInTheDocument()
    expect(screen.getByText(/desativar lembretes/i)).toBeInTheDocument()
    expect(mockTrackEvent).toHaveBeenCalledWith('click_settings_toggle_lembretes', {
      enabled: false,
    })
  })

  it('closes modal and tracks cancel when the user clicks Cancelar', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(mockResponse({ round_reminders: true }))

    renderPage()

    const toggle = await screen.findByRole('checkbox')
    await waitFor(() => expect(toggle).toBeChecked())

    await userEvent.click(toggle)
    await screen.findByRole('dialog')

    await userEvent.click(screen.getByRole('button', { name: /cancelar/i }))

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(
      fetchSpy.mock.calls.filter((c) => (c[1] as RequestInit)?.method === 'PATCH'),
    ).toHaveLength(0)
    expect(toggle).toBeChecked()
    expect(mockTrackEvent).toHaveBeenCalledWith('click_settings_cancelar_lembretes')
  })

  it('PATCHes the new preference and tracks confirm after confirmation', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(mockResponse({ round_reminders: true }))
      .mockResolvedValueOnce(mockResponse({ round_reminders: false }))

    renderPage()

    const toggle = await screen.findByRole('checkbox')
    await waitFor(() => expect(toggle).toBeChecked())

    await userEvent.click(toggle)
    await screen.findByRole('dialog')
    await userEvent.click(screen.getByRole('button', { name: /confirmar/i }))

    await waitFor(() => expect(toggle).not.toBeChecked())

    const patchCall = fetchSpy.mock.calls.find((c) => (c[1] as RequestInit)?.method === 'PATCH')
    expect(patchCall).toBeTruthy()
    expect(JSON.parse((patchCall![1] as RequestInit).body as string)).toEqual({
      round_reminders: false,
    })
    expect(mockTrackEvent).toHaveBeenCalledWith('click_settings_confirmar_lembretes', {
      enabled: false,
    })
  })

  it('shows a success message below the section after the PATCH succeeds', async () => {
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(mockResponse({ round_reminders: true }))
      .mockResolvedValueOnce(mockResponse({ round_reminders: false }))

    renderPage()

    const toggle = await screen.findByRole('checkbox')
    await waitFor(() => expect(toggle).toBeChecked())

    await userEvent.click(toggle)
    await screen.findByRole('dialog')
    await userEvent.click(screen.getByRole('button', { name: /confirmar/i }))

    const msg = await screen.findByRole('status')
    expect(msg).toHaveTextContent(/configuração salva/i)

    expect(toggle.compareDocumentPosition(msg) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('shows a retry button after initial load failure and recovers on retry', async () => {
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(mockResponse(null, false))
      .mockResolvedValueOnce(mockResponse({ round_reminders: true }))

    renderPage()

    const retryButton = await screen.findByRole('button', {
      name: /tentar novamente/i,
    })
    expect(retryButton).toBeInTheDocument()
    expect(screen.getByRole('checkbox')).toBeDisabled()

    await userEvent.click(retryButton)

    await waitFor(() =>
      expect(screen.queryByRole('button', { name: /tentar novamente/i })).not.toBeInTheDocument(),
    )
    await waitFor(() => expect(screen.getByRole('checkbox')).not.toBeDisabled())
  })

  it('rolls back the toggle when the PATCH fails', async () => {
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(mockResponse({ round_reminders: true }))
      .mockResolvedValueOnce(mockResponse(null, false))

    renderPage()

    const toggle = await screen.findByRole('checkbox')
    await waitFor(() => expect(toggle).toBeChecked())

    await userEvent.click(toggle)
    await screen.findByRole('dialog')
    await userEvent.click(screen.getByRole('button', { name: /confirmar/i }))

    await waitFor(() => expect(toggle).toBeChecked())
    expect(await screen.findByText(/Falha ao salvar/i)).toBeInTheDocument()
  })

  describe('Sair de todos os dispositivos', () => {
    it('asks for confirmation, POSTs logout-all and leaves the authenticated state', async () => {
      const onLogoutAll = vi.fn()
      const fetchSpy = vi
        .spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(mockResponse({ round_reminders: true }))
        .mockResolvedValueOnce(mockStatus(200))

      renderPage(onLogoutAll)
      await userEvent.click(await screen.findByRole('button', { name: 'Sair de todos' }))

      const dialog = await screen.findByRole('dialog')
      expect(dialog).toHaveTextContent(/inclusive neste/i)
      expect(fetchSpy.mock.calls.filter(isLogoutAll)).toHaveLength(0)

      const buttons = screen.getAllByRole('button', { name: 'Sair de todos' })
      await userEvent.click(buttons[buttons.length - 1])

      await waitFor(() => expect(onLogoutAll).toHaveBeenCalledTimes(1))
      const call = fetchSpy.mock.calls.find(isLogoutAll)!
      expect(String(call[0])).toBe('http://localhost:8787/auth/logout-all')
      expect((call[1] as RequestInit).credentials).toBe('include')
      expect(mockTrackEvent).toHaveBeenCalledWith('click_settings_sair_todos')
    })

    it('does nothing when the confirmation is cancelled', async () => {
      const onLogoutAll = vi.fn()
      const fetchSpy = vi
        .spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(mockResponse({ round_reminders: true }))

      renderPage(onLogoutAll)
      await userEvent.click(await screen.findByRole('button', { name: 'Sair de todos' }))
      await screen.findByRole('dialog')
      await userEvent.click(screen.getByRole('button', { name: /cancelar/i }))

      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
      expect(fetchSpy.mock.calls.filter(isLogoutAll)).toHaveLength(0)
      expect(onLogoutAll).not.toHaveBeenCalled()
    })

    it('keeps the user signed in and shows an error when the server fails', async () => {
      const onLogoutAll = vi.fn()
      vi.spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(mockResponse({ round_reminders: true }))
        .mockResolvedValueOnce(mockStatus(503))

      renderPage(onLogoutAll)
      await userEvent.click(await screen.findByRole('button', { name: 'Sair de todos' }))
      await screen.findByRole('dialog')
      const buttons = screen.getAllByRole('button', { name: 'Sair de todos' })
      await userEvent.click(buttons[buttons.length - 1])

      expect(
        await screen.findByText(/não foi possível sair de todos os dispositivos/i),
      ).toBeInTheDocument()
      expect(onLogoutAll).not.toHaveBeenCalled()
      expect(screen.getByRole('button', { name: 'Sair de todos' })).toBeEnabled()
    })
  })

  describe('Passkeys', () => {
    const samplePasskey = {
      id: 'cred-1',
      deviceType: 'singleDevice',
      backedUp: false,
      transports: ['internal'],
      createdAt: '2026-01-15T12:00:00.000Z',
      lastUsedAt: null,
    }

    it('lista passkeys e cria uma nova', async () => {
      let listed: typeof samplePasskey[] = [samplePasskey]
      mockListPasskeys.mockImplementation(async () => listed)
      mockRegisterPasskey.mockImplementation(async () => {
        listed = [
          samplePasskey,
          {
            id: 'cred-2',
            deviceType: 'multiDevice',
            backedUp: true,
            transports: ['internal', 'hybrid'],
            createdAt: '2026-02-01T12:00:00.000Z',
            lastUsedAt: null,
          },
        ]
        return 'ok'
      })
      vi.spyOn(globalThis, 'fetch').mockResolvedValue(mockResponse({ round_reminders: true }))

      renderPage()

      expect(await screen.findByRole('heading', { name: 'Passkeys' })).toBeInTheDocument()
      expect(await screen.findByText('Passkey deste aparelho')).toBeInTheDocument()
      expect(screen.getByText(/Criada em/)).toBeInTheDocument()

      await userEvent.click(screen.getByRole('button', { name: 'Criar passkey' }))
      await waitFor(() => expect(mockRegisterPasskey).toHaveBeenCalled())
      expect(mockTrackEvent).toHaveBeenCalledWith('passkey_created')
      expect(await screen.findByText('Passkey sincronizada')).toBeInTheDocument()
    })

    it('pede novo login com Google quando a sessão veio de uma passkey', async () => {
      mockListPasskeys.mockImplementation(async () => [samplePasskey])
      mockRegisterPasskey.mockResolvedValue('reauth')
      vi.spyOn(globalThis, 'fetch').mockResolvedValue(mockResponse({ round_reminders: true }))

      renderPage()

      await userEvent.click(await screen.findByRole('button', { name: 'Criar passkey' }))
      expect(
        await screen.findByText('Para criar uma passkey, saia e entre de novo com o Google.'),
      ).toBeInTheDocument()
    })

    it('remove passkey depois da confirmação', async () => {
      mockListPasskeys.mockImplementation(async () => [samplePasskey])
      mockDeletePasskey.mockResolvedValue(undefined)
      vi.spyOn(globalThis, 'fetch').mockResolvedValue(mockResponse({ round_reminders: true }))

      renderPage()
      expect(await screen.findByText('Passkey deste aparelho')).toBeInTheDocument()
      await waitFor(() =>
        expect(mockSignalAll).toHaveBeenCalledWith('u1', ['cred-1']),
      )
      const removeButton = screen.getByRole('button', {
        name: /Remover Passkey deste aparelho criada em/i,
      })
      await userEvent.click(removeButton)
      const dialog = await screen.findByRole('dialog')
      expect(dialog).toHaveTextContent(/neste aparelho/i)
      await userEvent.click(within(dialog).getByRole('button', { name: 'Remover' }))
      await waitFor(() => expect(mockDeletePasskey.mock.calls[0]?.[0]).toBe('cred-1'))
    })

    it('confirma remoção de passkey sincronizada sem falar só neste aparelho', async () => {
      mockListPasskeys.mockImplementation(async () => [
        {
          ...samplePasskey,
          id: 'cred-sync',
          deviceType: 'multiDevice',
          backedUp: true,
        },
      ])
      mockDeletePasskey.mockResolvedValue(undefined)
      vi.spyOn(globalThis, 'fetch').mockResolvedValue(mockResponse({ round_reminders: true }))

      renderPage()
      await userEvent.click(
        await screen.findByRole('button', {
          name: /Remover Passkey sincronizada criada em/i,
        }),
      )
      const dialog = await screen.findByRole('dialog')
      expect(dialog).toHaveTextContent(/sincronizada em nenhum aparelho/i)
      expect(dialog).not.toHaveTextContent(/neste aparelho/i)
    })

    it('invalida a lista quando a remoção responde 404', async () => {
      mockListPasskeys.mockImplementation(async () => [samplePasskey])
      mockDeletePasskey.mockRejectedValue(new Error('passkey_missing'))
      vi.spyOn(globalThis, 'fetch').mockResolvedValue(mockResponse({ round_reminders: true }))

      renderPage()
      await userEvent.click(
        await screen.findByRole('button', {
          name: /Remover Passkey deste aparelho criada em/i,
        }),
      )
      const dialog = await screen.findByRole('dialog')
      await userEvent.click(within(dialog).getByRole('button', { name: 'Remover' }))
      expect(await screen.findByText('Essa passkey já foi removida.')).toBeInTheDocument()
      await waitFor(() => expect(mockListPasskeys.mock.calls.length).toBeGreaterThan(1))
    })

    it('mostra que o aparelho já tem passkey desta conta', async () => {
      mockListPasskeys.mockImplementation(async () => [])
      mockRegisterPasskey.mockResolvedValue('duplicate')
      vi.spyOn(globalThis, 'fetch').mockResolvedValue(mockResponse({ round_reminders: true }))

      renderPage()
      await userEvent.click(await screen.findByRole('button', { name: 'Criar passkey' }))
      expect(
        await screen.findByText('Este aparelho já tem uma passkey desta conta.'),
      ).toBeInTheDocument()
    })
  })

  describe('ações de grupo no cabeçalho', () => {
    it('navega para o painel com estado para abrir o modal de criar ou entrar em grupo', async () => {
      mockListPasskeys.mockResolvedValue([])
      vi.spyOn(globalThis, 'fetch').mockResolvedValue(mockResponse({ round_reminders: true }))
      const { Route, Routes, useLocation } = await import('react-router-dom')
      function CaptureHome() {
        const { state } = useLocation()
        return (
          <div>
            Painel
            <span data-testid="captured-state">{JSON.stringify(state)}</span>
          </div>
        )
      }

      const creatorUser = { ...user, feature_flags: { create_group: true } }
      renderWithQuery(
        <MemoryRouter initialEntries={['/configuracoes']}>
          <Routes>
            <Route path="/" element={<CaptureHome />} />
            <Route
              path="/configuracoes"
              element={<SettingsPage user={creatorUser} onLogout={vi.fn()} onLogoutAll={vi.fn()} />}
            />
          </Routes>
        </MemoryRouter>,
      )

      await userEvent.click(screen.getByRole('button', { name: /Criar grupo/i }))
      expect(await screen.findByText('Painel')).toBeInTheDocument()
      expect(screen.getByTestId('captured-state')).toHaveTextContent('{"openModal":"create"}')
    })
  })
})
