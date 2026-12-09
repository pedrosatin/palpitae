import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { renderWithQuery } from '../../test-utils'
import GroupJoinPage from './GroupJoinPage'

const PUBLIC_ID = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'

vi.mock('../../analytics/funnel', () => ({
  trackJoinRequest: vi.fn(),
  trackJoinGroup: vi.fn(),
}))

vi.mock('../../analytics/ga', () => ({
  trackEvent: vi.fn(),
}))

vi.mock('../../lib/api', async () => {
  const actual = await vi.importActual<typeof import('../../lib/api')>('../../lib/api')
  return {
    ...actual,
    apiFetch: vi.fn(),
    readApiError: actual.readApiError,
  }
})

import { apiFetch } from '../../lib/api'
import { trackJoinRequest } from '../../analytics/funnel'

describe('GroupJoinPage', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({
          group: {
            group_name: 'Bolão da Firma',
            competition_name: 'Brasileirão',
            member_count: 3,
            join_requests_enabled: true,
          },
        }),
      ),
    )
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.clearAllMocks()
  })

  it('reserva a ficha e mantém o botão de entrada enquanto a prévia carrega', () => {
    vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})))
    renderWithQuery(
      <MemoryRouter initialEntries={[`/grupo/${PUBLIC_ID}`]}>
        <Routes>
          <Route path="/grupo/:publicId" element={<GroupJoinPage />} />
        </Routes>
      </MemoryRouter>,
    )

    const placeholder = screen.getByRole('status', { name: 'Carregando grupo' })
    expect(placeholder.querySelectorAll('[class*="detailRow"]')).toHaveLength(2)
    expect(screen.getByText(/Entrar com Google para pedir/i)).toBeInTheDocument()
  })

  it('mostra prévia sem nomes de membros', async () => {
    renderWithQuery(
      <MemoryRouter initialEntries={[`/grupo/${PUBLIC_ID}`]}>
        <Routes>
          <Route path="/grupo/:publicId" element={<GroupJoinPage />} />
        </Routes>
      </MemoryRouter>,
    )

    expect(await screen.findByRole('heading', { name: 'Bolão da Firma' })).toBeInTheDocument()
    expect(screen.getByText('Brasileirão')).toBeInTheDocument()
    expect(screen.getByText('3 pessoas')).toBeInTheDocument()
    expect(screen.queryByText(/Dono|Membro|admin/i)).not.toBeInTheDocument()
    expect(screen.getByText(/Entrar com Google para pedir/i)).toBeInTheDocument()
  })

  it('mostra o estado indisponível quando a prévia do grupo tem formato inesperado', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      Response.json({
        group: { group_name: { text: 'Bolão' }, member_count: 3, join_requests_enabled: true },
      }),
    )

    renderWithQuery(
      <MemoryRouter initialEntries={[`/grupo/${PUBLIC_ID}`]}>
        <Routes>
          <Route path="/grupo/:publicId" element={<GroupJoinPage />} />
        </Routes>
      </MemoryRouter>,
    )

    expect(
      await screen.findByRole('heading', { name: 'Alguém te chamou para um bolão' }),
    ).toBeInTheDocument()
  })

  it('usuário logado envia pedido', async () => {
    vi.mocked(apiFetch)
      .mockResolvedValueOnce(Response.json({ status: 'none' }))
      .mockResolvedValueOnce(
        Response.json({ request: { id: 'r1', status: 'pending' } }, { status: 201 }),
      )

    renderWithQuery(
      <MemoryRouter initialEntries={[`/grupo/${PUBLIC_ID}`]}>
        <Routes>
          <Route
            path="/grupo/:publicId"
            element={<GroupJoinPage user={{ id: 'u1', email: 'a@b.com', nickname: 'Ana' }} />}
          />
        </Routes>
      </MemoryRouter>,
    )

    await screen.findByRole('heading', { name: 'Bolão da Firma' })
    await userEvent.click(await screen.findByTestId('pedir-entrada'))
    await waitFor(() => expect(trackJoinRequest).toHaveBeenCalled())
    expect(await screen.findByText(/Pedido enviado/i)).toBeInTheDocument()
  })

  it('membro que já participa vê link para o grupo', async () => {
    vi.mocked(apiFetch).mockResolvedValue(Response.json({ status: 'member', group_id: 'g1' }))

    renderWithQuery(
      <MemoryRouter initialEntries={[`/grupo/${PUBLIC_ID}`]}>
        <Routes>
          <Route
            path="/grupo/:publicId"
            element={<GroupJoinPage user={{ id: 'u1', email: 'a@b.com', nickname: 'Ana' }} />}
          />
        </Routes>
      </MemoryRouter>,
    )

    expect(await screen.findByText('Você já participa')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Ir para o grupo' })).toHaveAttribute(
      'href',
      '/grupos/g1',
    )
    expect(screen.queryByTestId('pedir-entrada')).not.toBeInTheDocument()
  })

  it('pedido pendente: status sem group_id mostra aviso', async () => {
    vi.mocked(apiFetch).mockResolvedValue(Response.json({ status: 'pending' }))

    renderWithQuery(
      <MemoryRouter initialEntries={[`/grupo/${PUBLIC_ID}`]}>
        <Routes>
          <Route
            path="/grupo/:publicId"
            element={<GroupJoinPage user={{ id: 'u1', email: 'a@b.com', nickname: 'Ana' }} />}
          />
        </Routes>
      </MemoryRouter>,
    )

    expect(await screen.findByText(/Você já pediu entrada neste grupo/i)).toBeInTheDocument()
    expect(screen.queryByTestId('pedir-entrada')).not.toBeInTheDocument()
  })

  it('após enviar o pedido, remontar a página não mostra o botão de novo', async () => {
    vi.mocked(apiFetch)
      .mockResolvedValueOnce(Response.json({ status: 'none' }))
      .mockResolvedValueOnce(
        Response.json({ request: { id: 'r1', status: 'pending' } }, { status: 201 }),
      )

    const user = { id: 'u1', email: 'a@b.com', nickname: 'Ana' }
    const { queryClient, unmount } = renderWithQuery(
      <MemoryRouter initialEntries={[`/grupo/${PUBLIC_ID}`]}>
        <Routes>
          <Route path="/grupo/:publicId" element={<GroupJoinPage user={user} />} />
        </Routes>
      </MemoryRouter>,
    )

    await screen.findByRole('heading', { name: 'Bolão da Firma' })
    await userEvent.click(await screen.findByTestId('pedir-entrada'))
    await waitFor(() => expect(trackJoinRequest).toHaveBeenCalled())
    expect(queryClient.getQueryData(['groups', 'join-requests', 'me', PUBLIC_ID, user.id])).toEqual(
      { status: 'pending' },
    )

    unmount()

    vi.mocked(apiFetch).mockImplementationOnce(() => new Promise(() => {}))

    renderWithQuery(
      <MemoryRouter initialEntries={[`/grupo/${PUBLIC_ID}`]}>
        <Routes>
          <Route path="/grupo/:publicId" element={<GroupJoinPage user={user} />} />
        </Routes>
      </MemoryRouter>,
      { queryClient },
    )

    expect(await screen.findByText(/Você já pediu entrada neste grupo/i)).toBeInTheDocument()
    expect(screen.queryByTestId('pedir-entrada')).not.toBeInTheDocument()
  })

  it('409 já é membro atualiza o cache de membership', async () => {
    vi.mocked(apiFetch)
      .mockResolvedValueOnce(Response.json({ status: 'none' }))
      .mockResolvedValueOnce(
        Response.json({ error: 'Você já é membro deste grupo', group_id: 'g1' }, { status: 409 }),
      )

    const user = { id: 'u1', email: 'a@b.com', nickname: 'Ana' }
    const { queryClient } = renderWithQuery(
      <MemoryRouter initialEntries={[`/grupo/${PUBLIC_ID}`]}>
        <Routes>
          <Route path="/grupo/:publicId" element={<GroupJoinPage user={user} />} />
        </Routes>
      </MemoryRouter>,
    )

    await screen.findByRole('heading', { name: 'Bolão da Firma' })
    await userEvent.click(await screen.findByTestId('pedir-entrada'))

    expect(await screen.findByText('Você já participa')).toBeInTheDocument()
    expect(queryClient.getQueryData(['groups', 'join-requests', 'me', PUBLIC_ID, user.id])).toEqual(
      { status: 'member', groupId: 'g1' },
    )
  })
})
