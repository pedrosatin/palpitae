import { act, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readVisitShape, writeVisitShape } from '../../lib/visitShape'
import { renderWithQuery as render } from '../../test-utils'
import DashboardPage from './DashboardPage'
import type * as Passkeys from '../../lib/passkeys'

const authenticator = vi.hoisted(() => ({ available: vi.fn<() => Promise<boolean>>() }))

vi.mock('../../lib/passkeys', async (original) => ({
  ...(await original<typeof Passkeys>()),
  platformAuthenticatorAvailable: authenticator.available,
}))
vi.mock('../../analytics/ga', () => ({ trackEvent: vi.fn() }))
vi.mock('./SeasonInvitesPanel', () => ({ default: () => null }))
vi.mock('./hooks/useSeasonInvites', () => ({
  useSeasonInvites: () => ({ invites: [], settled: true, loadError: null, removeInvite: vi.fn() }),
}))

const OFFER = '[aria-label="Entrar mais rápido neste aparelho"]'

const group = {
  id: 'g',
  name: 'Grupo',
  is_admin: false,
  competition_id: 'c',
  competition_name: 'Campeonato',
  created_at: '2026-01-01T00:00:00Z',
  member_count: 2,
  user_position: 1,
  user_points: 0,
  pending_predictions: 0,
}

function renderPage() {
  vi.spyOn(globalThis, 'fetch').mockResolvedValue({
    ok: true,
    json: async () => ({ groups: [group], matched_invite_group_id: null }),
  } as Response)
  return render(
    <MemoryRouter>
      <DashboardPage user={{ id: 'u', email: 'u@example.com' }} onLogout={vi.fn()} />
    </MemoryRouter>,
  )
}

beforeEach(() => localStorage.clear())

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('memória do Painel', () => {
  it('não promete a oferta de passkey sem tê-la mostrado antes', () => {
    localStorage.setItem('palpitae:passkey-offer', 'pending')
    authenticator.available.mockReturnValue(new Promise(() => {}))
    renderPage()
    expect(document.querySelector(OFFER)).toBeNull()
  })

  it('esquece a oferta quando a verificação assíncrona a recusa', async () => {
    localStorage.setItem('palpitae:passkey-offer', 'pending')
    writeVisitShape('painel', { active: 1, passkey: true })
    let answer!: (available: boolean) => void
    authenticator.available.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve
      }),
    )
    renderPage()
    expect(document.querySelector(OFFER)).not.toBeNull()
    await act(async () => answer(false))
    await screen.findByRole('heading', { name: 'Seus grupos' })
    await waitFor(() => expect(readVisitShape('painel').passkey).toBe(false))
    expect(document.querySelector(OFFER)).toBeNull()
  })

  it('regrava por quadro quando o tamanho muda, só se a forma mudar', async () => {
    let resize!: () => void
    const disconnect = vi.fn()
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: () => void) {
          resize = callback
        }
        observe() {}
        disconnect = disconnect
      },
    )
    const frames: FrameRequestCallback[] = []
    vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => frames.push(run))
    vi.stubGlobal('cancelAnimationFrame', (id: number) => (frames[id - 1] = () => {}))
    let height = 20
    vi.spyOn(window, 'getComputedStyle').mockReturnValue({
      lineHeight: '20px',
    } as CSSStyleDeclaration)
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
      () => ({ height }) as DOMRect,
    )
    const view = renderPage()
    await waitFor(() => expect(readVisitShape('painel').active0).toBe(1))
    const write = vi.spyOn(Storage.prototype, 'setItem')
    const flush = () => frames.splice(0).forEach((run) => run(0))

    resize()
    flush()
    expect(write).not.toHaveBeenCalled()

    height = 40
    resize()
    resize()
    flush()
    expect(write).toHaveBeenCalledOnce()
    expect(readVisitShape('painel').active0).toBe(2)

    view.unmount()
    expect(disconnect).toHaveBeenCalled()
  })
})
