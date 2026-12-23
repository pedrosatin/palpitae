import { cleanup, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderWithQuery } from '../../test-utils'
import * as ga from '../../analytics/ga'
import { readVisitShape } from '../../lib/visitShape'
import PredictionsModal, { groupedByGroupName } from './PredictionsModal'
import { UserPrediction } from './types'

vi.mock('../../analytics/ga', () => ({ trackEvent: vi.fn() }))
const mockTrackEvent = vi.mocked(ga.trackEvent)

const member = {
  user_id: 'u1',
  display_name: 'Pedro',
  avatar_url: null,
  role: 'owner',
  joined_at: '2026-01-01T00:00:00Z',
  total_points: 20,
  exact_hits: 3,
}

const mockPredictions: UserPrediction[] = [
  {
    match_id: 'm1',
    predicted_home_score: 2,
    predicted_away_score: 1,
    points_awarded: 3,
    match_status: 'finished',
    match_start_time: '2026-01-01T15:00:00Z',
    home_score: 2,
    away_score: 1,
    round: 'r1',
    round_label: 'Rodada 1',
    group_name: 'A',
    home_team_name: 'Time A',
    home_team_short_name: 'TMA',
    home_team_logo: 'logoA.png',
    away_team_name: 'Time B',
    away_team_short_name: 'TMB',
    away_team_logo: 'logoB.png',
  },
  {
    match_id: 'm2',
    predicted_home_score: null,
    predicted_away_score: null,
    points_awarded: null,
    match_status: 'scheduled',
    match_start_time: '2026-01-02T15:00:00Z',
    home_score: null,
    away_score: null,
    round: 'r2',
    round_label: 'Rodada 2',
    group_name: 'A',
    home_team_name: 'Time C',
    home_team_short_name: 'TMC',
    home_team_logo: 'logoC.png',
    away_team_name: 'Time D',
    away_team_short_name: 'TMD',
    away_team_logo: 'logoD.png',
  },
]

function mockFetch(responseType: 'success' | 'empty' | 'error' = 'success') {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
    if (responseType === 'error') {
      return { ok: false } as Response
    }

    return {
      ok: true,
      json: async () => ({
        predictions: responseType === 'empty' ? [] : mockPredictions,
        default_round: responseType === 'empty' ? null : 'r1',
      }),
    } as Response
  })
}

describe('PredictionsModal', () => {
  it('exibe a sequência recebida do ranking com a rodada de referência e a regra', () => {
    mockFetch()
    renderWithQuery(
      <PredictionsModal
        member={member}
        groupId="g1"
        onClose={() => {}}
        streak={8}
        referenceRound="34"
      />,
    )
    const streakEl = screen.getByText(
      '8 rodadas seguidas com pelo menos 80% dos jogos exigidos palpitados (até a rodada 34).',
    )
    expect(streakEl).toHaveAttribute('title', expect.stringContaining('arredondado para cima'))
    expect(streakEl.className).toMatch(/modalStreak/)
  })

  it.each([0, 2])('omite a sequência %i abaixo do mínimo no perfil do membro', (streak) => {
    mockFetch()
    renderWithQuery(
      <PredictionsModal
        member={member}
        groupId="g1"
        onClose={() => {}}
        streak={streak}
        referenceRound="34"
      />,
    )
    expect(screen.queryByText(/80%/)).not.toBeInTheDocument()
  })

  beforeEach(() => {
    vi.restoreAllMocks()
    mockTrackEvent.mockClear()
  })

  it('renders loading state initially', () => {
    mockFetch()
    renderWithQuery(<PredictionsModal member={member} groupId="g1" onClose={() => {}} />)
    expect(screen.getByText('Carregando palpites...')).toBeInTheDocument()
  })

  it('renders error state on fetch failure', async () => {
    mockFetch('error')
    renderWithQuery(<PredictionsModal member={member} groupId="g1" onClose={() => {}} />)
    await waitFor(() => {
      expect(screen.getByText('Erro ao carregar palpites')).toBeInTheDocument()
    })
  })

  it('renders empty state when no predictions are returned', async () => {
    mockFetch('empty')
    renderWithQuery(<PredictionsModal member={member} groupId="g1" onClose={() => {}} />)
    await waitFor(() => {
      expect(screen.getByText('Nenhum jogo encontrado.')).toBeInTheDocument()
    })
  })

  it('renders predictions and handles analytics on round navigation', async () => {
    mockFetch()
    renderWithQuery(<PredictionsModal member={member} groupId="g1" onClose={() => {}} />)

    await waitFor(() => {
      expect(screen.getByText('TMA')).toBeInTheDocument()
    })

    expect(screen.queryByText('TMC')).not.toBeInTheDocument()

    const user = userEvent.setup()

    const nextBtn = screen.getByRole('button', { name: 'Próxima rodada' })
    await user.click(nextBtn)

    expect(mockTrackEvent).toHaveBeenCalledWith('click_leaderboard_proxima_rodada', { round: 'r2' })

    await waitFor(() => {
      expect(screen.getByText('TMC')).toBeInTheDocument()
    })

    expect(screen.getByText(/02\/01, 12:00/)).toBeInTheDocument()

    const prevBtn = screen.getByRole('button', { name: 'Rodada anterior' })
    await user.click(prevBtn)

    expect(mockTrackEvent).toHaveBeenCalledWith('click_leaderboard_rodada_anterior', {
      round: 'r1',
    })

    const select = screen.getByRole('combobox')
    await user.selectOptions(select, 'r2')

    expect(mockTrackEvent).toHaveBeenCalledWith('change_leaderboard_rodada', { round: 'r2' })
  })
})

describe('forma da visita dos palpites do membro', () => {
  const scope = 'palpites-membro:g1'

  beforeEach(() => {
    vi.restoreAllMocks()
    localStorage.clear()
  })

  function open() {
    renderWithQuery(<PredictionsModal member={member} groupId="g1" onClose={() => {}} />)
  }

  it('não grava durante a carga', () => {
    vi.spyOn(globalThis, 'fetch').mockReturnValue(new Promise<Response>(() => {}))
    open()
    expect(screen.getByRole('status')).toBeInTheDocument()
    expect(readVisitShape(scope)).toEqual({})
  })

  it('não grava em erro', async () => {
    mockFetch('error')
    open()
    await screen.findByText('Erro ao carregar palpites')
    expect(readVisitShape(scope)).toEqual({})
  })

  it('grava só contagens e booleanos da rodada padrão', async () => {
    mockFetch()
    open()
    await screen.findByText('TMA')
    await userEvent.setup().click(screen.getByRole('button', { name: 'Próxima rodada' }))
    expect(readVisitShape(scope)).toEqual({
      matches: 1,
      groups: 1,
      unpicked: 0,
      firstUnpicked: false,
      finished: true,
      classified: 0,
      firstClassified: false,
    })
  })

  const pick = { predicted_home_score: 1, predicted_away_score: 1 }
  const cases: [string, Partial<UserPrediction>[]][] = [
    [
      'classificado previsto só na segunda partida',
      [{ ...pick }, { ...pick, predicted_classified: 'home' }],
    ],
    [
      'classificado previsto só na primeira, com jogo sem palpite no fim',
      [{ ...pick, predicted_classified: 'away' }, { ...pick }, {}],
    ],
    [
      'cinco jogos em quatro grupos',
      ['A', 'A', 'B', 'C', 'D'].map((group_name) => ({ ...pick, group_name })),
    ],
  ]

  it.each(cases)('repete as linhas da visita anterior: %s', async (_, overrides) => {
    const predictions = overrides.map((override, index) => ({
      ...mockPredictions[1],
      group_name: null,
      ...override,
      match_id: `m${index}`,
    }))
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ predictions, default_round: 'r2' })),
    )
    const lines = () => {
      const dialog = screen.getByRole('dialog')
      return {
        items: Array.from(dialog.querySelectorAll('li'), (item) => item.querySelectorAll('p').length),
        groups: dialog.querySelectorAll('h4').length,
      }
    }
    open()
    await screen.findAllByRole('listitem')
    const loaded = lines()
    cleanup()

    vi.spyOn(globalThis, 'fetch').mockReturnValue(new Promise<Response>(() => {}))
    open()
    expect(screen.getByRole('status')).toBeInTheDocument()
    expect(lines()).toEqual(loaded)
  })
})

describe('groupedByGroupName', () => {
  const basePrediction = {
    match_id: 'm1',
    predicted_home_score: null,
    predicted_away_score: null,
    points_awarded: null,
    match_status: 'scheduled',
    match_start_time: '2026-01-01T00:00:00Z',
    home_score: null,
    away_score: null,
    round: 'r1',
    round_label: 'Round 1',
    home_team_name: 'Team A',
    home_team_short_name: 'A',
    home_team_logo: 'logo-a.png',
    away_team_name: 'Team B',
    away_team_short_name: 'B',
    away_team_logo: 'logo-b.png',
  }

  it('handles an empty array', () => {
    expect(groupedByGroupName([])).toEqual([])
  })

  it('groups consecutive items with the same group_name', () => {
    const predictions: UserPrediction[] = [
      { ...basePrediction, match_id: 'm1', group_name: 'A' },
      { ...basePrediction, match_id: 'm2', group_name: 'A' },
      { ...basePrediction, match_id: 'm3', group_name: 'B' },
    ]

    const result = groupedByGroupName(predictions)

    expect(result).toHaveLength(2)
    expect(result[0][0]).toBe('A')
    expect(result[0][1]).toHaveLength(2)
    expect(result[0][1][0].match_id).toBe('m1')
    expect(result[0][1][1].match_id).toBe('m2')

    expect(result[1][0]).toBe('B')
    expect(result[1][1]).toHaveLength(1)
    expect(result[1][1][0].match_id).toBe('m3')
  })

  it('groups items with null group_name', () => {
    const predictions: UserPrediction[] = [
      { ...basePrediction, match_id: 'm1', group_name: null },
      { ...basePrediction, match_id: 'm2', group_name: null },
    ]

    const result = groupedByGroupName(predictions)

    expect(result).toHaveLength(1)
    expect(result[0][0]).toBeNull()
    expect(result[0][1]).toHaveLength(2)
  })

  it('creates new groups for alternating group_names', () => {
    const predictions: UserPrediction[] = [
      { ...basePrediction, match_id: 'm1', group_name: 'A' },
      { ...basePrediction, match_id: 'm2', group_name: 'B' },
      { ...basePrediction, match_id: 'm3', group_name: 'A' },
    ]

    const result = groupedByGroupName(predictions)

    expect(result).toHaveLength(3)
    expect(result[0][0]).toBe('A')
    expect(result[0][1]).toHaveLength(1)
    expect(result[0][1][0].match_id).toBe('m1')

    expect(result[1][0]).toBe('B')
    expect(result[1][1]).toHaveLength(1)
    expect(result[1][1][0].match_id).toBe('m2')

    expect(result[2][0]).toBe('A')
    expect(result[2][1]).toHaveLength(1)
    expect(result[2][1][0].match_id).toBe('m3')
  })
})
