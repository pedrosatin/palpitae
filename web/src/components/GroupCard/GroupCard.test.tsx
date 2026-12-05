import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import GroupCard, { type GroupWithStats } from './GroupCard'

const mockTrackEvent = vi.fn()
vi.mock('../../analytics/ga', () => ({
  trackEvent: (...args: unknown[]) => mockTrackEvent(...args),
}))

const baseGroup = {
  id: 'group-1',
  name: 'Meu Grupo',
  is_admin: false,
  competition_id: 'comp-1',
  competition_name: 'Brasileirão 2026',
  created_at: '2026-01-01T00:00:00Z',
  member_count: 5,
  user_position: 2,
  user_points: 10,
  pending_predictions: 0,
}

describe('GroupCard', () => {
  const onClick = vi.fn()

  beforeEach(() => {
    onClick.mockClear()
    mockTrackEvent.mockClear()
  })

  function renderGroup(overrides: Partial<GroupWithStats> = {}) {
    return render(
      <MemoryRouter>
        <ul>
          <GroupCard
            group={{ ...baseGroup, ...overrides }}
            nowMs={Date.parse('2026-11-12T15:00:00Z')}
            onClick={onClick}
          />
        </ul>
      </MemoryRouter>,
    )
  }

  it('resume campeonato, posição e pontos em uma linha', () => {
    renderGroup({ is_admin: true })
    expect(screen.getByRole('heading', { name: 'Meu Grupo' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Abrir grupo Meu Grupo' })).toHaveAccessibleDescription(
      'Brasileirão 2026 · 2º de 5 · 10 pts',
    )
    expect(screen.queryByText('Admin')).not.toBeInTheDocument()
  })

  it('mostra a contagem de membros antes de existir posição', () => {
    renderGroup({ user_position: null })
    expect(screen.getByText('Brasileirão 2026 · 5 membros · 10 pts')).toBeInTheDocument()
  })

  it.each([
    [1, 'falta 1'],
    [8, 'faltam 8'],
  ])('resume %i pendências', (count, text) => {
    renderGroup({ pending_predictions: count, live_matches: 2 })
    expect(screen.getByText(text)).toBeInTheDocument()
    expect(screen.queryByText('2 jogos ao vivo')).not.toBeInTheDocument()
  })

  it.each([
    [{ live_matches: 2 }, '2 jogos ao vivo'],
    [{ next_match_at: null }, 'Sem jogos marcados'],
    [
      {
        current_round_label: 'Rodada 35',
        current_round_agreement: 'fs',
        next_match_at: '2026-11-14T21:30:00Z',
      } as const,
      'Rodada 35 completa ✓ · próximo jogo sáb 18:30',
    ],
  ])('mostra o status sem pendência (%j)', (fields, text) => {
    renderGroup(fields)
    expect(screen.getByText(text)).toBeInTheDocument()
  })

  it('descreve a rodada completa ao leitor de tela sem "✓" e "·"', () => {
    renderGroup({
      current_round_label: 'Rodada 35',
      current_round_agreement: 'fs',
      next_match_at: '2026-11-14T21:30:00Z',
    })
    expect(screen.getByRole('link', { name: 'Abrir grupo Meu Grupo' })).toHaveAccessibleDescription(
      'Brasileirão 2026 · 2º de 5 · 10 pts Rodada 35 completa, próximo jogo sáb 18:30',
    )
  })

  it('abre o grupo pelo link e registra o clique', async () => {
    renderGroup()
    const link = screen.getByRole('link', { name: 'Abrir grupo Meu Grupo' })
    expect(link).toHaveAttribute('href', '/grupos/group-1')
    await userEvent.click(link)
    expect(onClick).toHaveBeenCalledOnce()
  })

  it('deixa o navegador tratar Ctrl-clique', () => {
    renderGroup()
    const link = screen.getByRole('link', { name: 'Abrir grupo Meu Grupo' })
    const event = new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true })
    fireEvent(link, event)
    expect(event.defaultPrevented).toBe(false)
    expect(onClick).not.toHaveBeenCalled()
  })

  const finished = {
    competition_status: 'finished' as const,
    podium: [{ position: 1, display: 'João', points: 152, is_you: false }],
  }

  it('resume o resultado e abre o cartão de compartilhamento', async () => {
    renderGroup({ ...finished, pending_predictions: 8 })
    expect(
      screen.getByText('Encerrado · campeão: João, 152 pts · você ficou em 2º'),
    ).toBeInTheDocument()
    expect(screen.queryByText('faltam 8')).not.toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Compartilhar resultado' }))

    expect(mockTrackEvent).toHaveBeenCalledWith('click_groupcard_compartilhar')
    expect(
      await screen.findByRole('dialog', { name: 'Compartilhar resultado' }),
    ).toBeInTheDocument()
    expect(onClick).not.toHaveBeenCalled()
  })

  it('permite grupo encerrado sem pódio e sem posição', () => {
    renderGroup({ ...finished, podium: null, user_position: null })
    expect(screen.getByText('Encerrado')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Compartilhar resultado' })).not.toBeInTheDocument()
  })
})
