// @vitest-environment jsdom

import '@testing-library/jest-dom'

import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { groupsListQueryKey } from '../../lib/groupsList'
import { createTestQueryClient, renderWithQuery as render } from '../../test-utils'
import { RenameGroupModal } from './RenameGroupModal'
import { apiFetch } from '../../lib/api'
import { trackEvent } from '../../analytics/ga'

vi.mock('../../lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/api')>()),
  apiFetch: vi.fn(),
}))

vi.mock('../../analytics/ga', () => ({
  trackEvent: vi.fn(),
}))

describe('RenameGroupModal', () => {
  const defaultProps = {
    isOpen: true,
    onClose: vi.fn(),
    groupId: 'group-123',
    currentName: 'Old Name',
    onRenamed: vi.fn(),
  }

  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('renders correctly with current name', () => {
    render(<RenameGroupModal {...defaultProps} />)

    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Editar nome do grupo' })).toBeInTheDocument()
    expect(screen.getByDisplayValue('Old Name')).toBeInTheDocument()
  })

  it('shows error when name is too short', async () => {
    const user = userEvent.setup({ delay: null })
    render(<RenameGroupModal {...defaultProps} />)

    const input = screen.getByDisplayValue('Old Name')
    await user.clear(input)
    await user.type(input, 'A')

    await user.click(screen.getByRole('button', { name: 'Salvar' }))

    expect(screen.getByText('Nome deve ter entre 2 e 30 caracteres')).toBeInTheDocument()
    expect(apiFetch).not.toHaveBeenCalled()
  })

  it('submits form successfully', async () => {
    const user = userEvent.setup({ delay: null })
    vi.mocked(apiFetch).mockResolvedValueOnce({
      ok: true,
      json: async () => ({}),
    } as unknown as Response)

    const queryClient = createTestQueryClient()
    queryClient.setQueryData(groupsListQueryKey('u1'), { groups: [], matched_invite_group_id: null })
    render(<RenameGroupModal {...defaultProps} />, { queryClient })

    const input = screen.getByDisplayValue('Old Name')
    await user.clear(input)
    await user.type(input, 'New Name')

    await user.click(screen.getByRole('button', { name: 'Salvar' }))

    await waitFor(() => {
      expect(apiFetch).toHaveBeenCalledWith(expect.stringContaining('/groups/group-123'), {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'New Name' }),
      })
    })

    expect(trackEvent).toHaveBeenCalledWith('submit_renomear_grupo')
    expect(queryClient.getQueryState(groupsListQueryKey('u1'))?.isInvalidated).toBe(true)
    expect(defaultProps.onRenamed).toHaveBeenCalledWith('New Name')
    expect(defaultProps.onClose).toHaveBeenCalled()
  })

  it('handles API error correctly', async () => {
    const user = userEvent.setup({ delay: null })
    vi.mocked(apiFetch).mockResolvedValueOnce({
      ok: false,
      json: async () => ({ error: 'Custom API error' }),
    } as unknown as Response)

    render(<RenameGroupModal {...defaultProps} />)

    const input = screen.getByDisplayValue('Old Name')
    await user.clear(input)
    await user.type(input, 'New Name')

    await user.click(screen.getByRole('button', { name: 'Salvar' }))

    await waitFor(() => {
      expect(screen.getByText('Custom API error')).toBeInTheDocument()
    })

    expect(defaultProps.onRenamed).not.toHaveBeenCalled()
    expect(defaultProps.onClose).not.toHaveBeenCalled()
  })

  it('mostra aviso de conexão quando a rede falha', async () => {
    const user = userEvent.setup({ delay: null })
    vi.mocked(apiFetch).mockRejectedValueOnce(new TypeError('Failed to fetch'))

    render(<RenameGroupModal {...defaultProps} />)

    const input = screen.getByDisplayValue('Old Name')
    await user.clear(input)
    await user.type(input, 'New Name')
    await user.click(screen.getByRole('button', { name: 'Salvar' }))

    expect(await screen.findByText('Erro de conexão. Tente novamente.')).toBeInTheDocument()
    expect(screen.queryByText('Failed to fetch')).not.toBeInTheDocument()
  })

  it('mostra aviso legível quando a resposta de erro não é JSON', async () => {
    const user = userEvent.setup({ delay: null })
    vi.mocked(apiFetch).mockResolvedValueOnce(
      new Response('<html><body><h1>502 Bad Gateway</h1></body></html>', { status: 502 }),
    )

    render(<RenameGroupModal {...defaultProps} />)

    const input = screen.getByDisplayValue('Old Name')
    await user.clear(input)
    await user.type(input, 'New Name')
    await user.click(screen.getByRole('button', { name: 'Salvar' }))

    expect(await screen.findByText('Erro de conexão. Tente novamente.')).toBeInTheDocument()
    expect(defaultProps.onRenamed).not.toHaveBeenCalled()
  })
})

it('edita pontos de classificado e informa o valor salvo ao grupo', async () => {
  vi.mocked(apiFetch).mockResolvedValueOnce({ ok: true, json: async () => ({}) } as Response)
  const onPointsClassifiedChanged = vi.fn()
  render(
    <RenameGroupModal
      isOpen
      onClose={vi.fn()}
      groupId="g"
      currentName="Grupo"
      currentPointsClassified={0}
      onRenamed={vi.fn()}
      onPointsClassifiedChanged={onPointsClassifiedChanged}
    />,
  )
  const user = userEvent.setup()
  const input = screen.getByRole('spinbutton', { name: 'Bônus classificado' })
  await user.clear(input)
  await user.type(input, '4')
  await user.click(screen.getByRole('button', { name: 'Salvar' }))
  await waitFor(() => expect(onPointsClassifiedChanged).toHaveBeenCalledWith(4))
  expect(apiFetch).toHaveBeenLastCalledWith(
    expect.stringContaining('/groups/g'),
    expect.objectContaining({ body: JSON.stringify({ name: 'Grupo', points_classified: 4 }) }),
  )
})

it('desliga o jogo em dobro nas configurações e avisa a página do grupo', async () => {
  vi.mocked(apiFetch).mockResolvedValueOnce({ ok: true, json: async () => ({}) } as Response)
  const onDoubleMatchEnabledChanged = vi.fn()
  render(
    <RenameGroupModal
      isOpen
      onClose={vi.fn()}
      groupId="g"
      currentName="Grupo"
      currentDoubleMatchEnabled={true}
      onRenamed={vi.fn()}
      onDoubleMatchEnabledChanged={onDoubleMatchEnabledChanged}
    />,
  )
  const user = userEvent.setup()
  const toggle = screen.getByRole('checkbox', { name: /Jogo em dobro/ })
  expect(toggle).toBeChecked()
  await user.click(toggle)
  expect(trackEvent).toHaveBeenCalledWith('click_configurar_grupo_jogo_em_dobro', {
    enabled: false,
  })
  await user.click(screen.getByRole('button', { name: 'Salvar' }))
  await waitFor(() => expect(onDoubleMatchEnabledChanged).toHaveBeenCalledWith(false))
  expect(apiFetch).toHaveBeenLastCalledWith(
    expect.stringContaining('/groups/g'),
    expect.objectContaining({
      body: JSON.stringify({ name: 'Grupo', double_match_enabled: false }),
    }),
  )
})

it('não envia double_match_enabled quando o flag não muda', async () => {
  vi.mocked(apiFetch).mockResolvedValueOnce({ ok: true, json: async () => ({}) } as Response)
  render(
    <RenameGroupModal
      isOpen
      onClose={vi.fn()}
      groupId="g"
      currentName="Grupo"
      currentDoubleMatchEnabled={true}
      onRenamed={vi.fn()}
    />,
  )
  const user = userEvent.setup()
  await user.click(screen.getByRole('button', { name: 'Salvar' }))
  await waitFor(() =>
    expect(apiFetch).toHaveBeenLastCalledWith(
      expect.stringContaining('/groups/g'),
      expect.objectContaining({ body: JSON.stringify({ name: 'Grupo' }) }),
    ),
  )
})
