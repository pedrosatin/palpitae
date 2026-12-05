import { act } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHookWithQuery as renderHook } from '../../test-utils'
import { useMatchCard } from './useMatchCard'
import type { Match, Prediction } from './types'

vi.mock('../../analytics/ga', () => ({ trackEvent: vi.fn() }))
function makeMatch(overrides: Partial<Match> = {}): Match {
  return {
    id: 'match-1',
    start_time: new Date(Date.now() + 3_600_000).toISOString(),
    status: 'scheduled',
    home_score: null,
    away_score: null,
    phase: 'group',
    round: '1',
    round_label: 'Rodada 1',
    group_name: null,
    home_team_id: 'ht-1',
    home_team_name: 'Brasil',
    home_team_short_name: 'BRA',
    home_team_logo: '/bra.png',
    away_team_id: 'at-1',
    away_team_name: 'Argentina',
    away_team_short_name: 'ARG',
    away_team_logo: '/arg.png',
    ...overrides,
  }
}

function makePrediction(overrides: Partial<Prediction> = {}): Prediction {
  return {
    id: 'pred-1',
    match_id: 'match-1',
    predicted_home_score: 1,
    predicted_away_score: 2,
    points_awarded: 0,
    locked: 0,
    updated_at: '2026-01-01T00:00:00Z',
    ...overrides,
  }
}

describe('useMatchCard', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('começa com os dois campos vazios quando não há palpite', () => {
    const { result } = renderHook(() => useMatchCard({ match: makeMatch(), prediction: undefined }))

    expect(result.current.home).toBe('')
    expect(result.current.away).toBe('')
    expect(result.current.penaltyWinner).toBeNull()
    expect(result.current.status).toBe('empty')
  })

  it('marca o palpite salvo até o placar mudar', () => {
    const { result } = renderHook(() =>
      useMatchCard({ match: makeMatch(), prediction: makePrediction() }),
    )

    expect(result.current.status).toBe('saved')

    act(() => {
      result.current.updateHome('4')
    })
    expect(result.current.status).toBe('dirty')
  })

  it('initializes with prediction values', () => {
    const prediction = makePrediction({
      predicted_home_score: 3,
      predicted_away_score: 1,
      predicted_penalty_winner: 'home',
    })
    const { result } = renderHook(() =>
      useMatchCard({
        match: makeMatch(),
        prediction,
      }),
    )

    expect(result.current.home).toBe('3')
    expect(result.current.away).toBe('1')
    expect(result.current.penaltyWinner).toBe('home')
  })

  it('updates score correctly and clears penalty winner if leaving draw', () => {
    const match = makeMatch({ decides_on_penalties: true })
    const prediction = makePrediction({
      predicted_home_score: 1,
      predicted_away_score: 1,
      predicted_penalty_winner: 'home',
    })
    const onDraftChange = vi.fn()
    const onPenaltyDraftChange = vi.fn()

    const { result } = renderHook(() =>
      useMatchCard({
        match,
        prediction,
        onDraftChange,
        onPenaltyDraftChange,
      }),
    )

    expect(result.current.home).toBe('1')
    expect(result.current.away).toBe('1')
    expect(result.current.penaltyWinner).toBe('home')

    act(() => {
      result.current.updateHome('2')
    })

    expect(result.current.home).toBe('2')
    expect(onDraftChange).toHaveBeenCalledWith('match-1', '2', '1')
    expect(result.current.penaltyWinner).toBeNull()
    expect(onPenaltyDraftChange).toHaveBeenCalledWith('match-1', null)
  })

  it('handleScoreInput validates input', () => {
    const { result } = renderHook(() =>
      useMatchCard({
        match: makeMatch(),
        prediction: undefined,
      }),
    )

    let updatedValue = ''
    const updateFn = (v: string) => {
      updatedValue = v
    }

    act(() => {
      result.current.handleScoreInput('1', updateFn)
    })
    expect(updatedValue).toBe('1')

    act(() => {
      result.current.handleScoreInput('12', updateFn)
    })
    expect(updatedValue).toBe('12')

    act(() => {
      result.current.handleScoreInput('', updateFn)
    })
    expect(updatedValue).toBe('')

    updatedValue = 'unchanged'
    act(() => {
      result.current.handleScoreInput('123', updateFn)
    })
    expect(updatedValue).toBe('unchanged')

    act(() => {
      result.current.handleScoreInput('a', updateFn)
    })
    expect(updatedValue).toBe('unchanged')
  })

  it('selectOutcome logic for home', () => {
    const onSave = vi.fn()
    const onDraftChange = vi.fn()

    const { result } = renderHook(() =>
      useMatchCard({ match: makeMatch(), prediction: undefined, onSave, onDraftChange }),
    )

    act(() => {
      result.current.selectOutcome('home')
    })

    expect(result.current.home).toBe('1')
    expect(result.current.away).toBe('0')
    expect(result.current.selectedOutcome).toBe('home')
    expect(onDraftChange).toHaveBeenCalledWith('match-1', '1', '0')
    expect(onSave).toHaveBeenCalledWith('match-1', 1, 0, null)
  })

  it('selectPenaltyWinner logic updates state and saves if outcomeOnly', () => {
    const onPenaltyDraftChange = vi.fn()
    const onSave = vi.fn()

    const { result } = renderHook(() =>
      useMatchCard({
        match: makeMatch({ decides_on_penalties: true }),
        prediction: undefined,
        outcomeOnly: true,
        onSave,
        onPenaltyDraftChange,
      }),
    )

    act(() => {
      result.current.selectOutcome('draw')
    })
    expect(onSave).not.toHaveBeenCalled()
    act(() => {
      result.current.selectPenaltyWinner('away')
    })

    expect(result.current.penaltyWinner).toBe('away')
    expect(onPenaltyDraftChange).toHaveBeenCalledWith('match-1', 'away')
    expect(onSave).toHaveBeenCalledWith('match-1', 0, 0, 'away')
  })

  it('não grava 0×0 quando o pênalti chega com os campos vazios no modo só vencedor', () => {
    const onSave = vi.fn()
    const { result } = renderHook(() =>
      useMatchCard({
        match: makeMatch({ decides_on_penalties: true }),
        prediction: undefined,
        outcomeOnly: true,
        onSave,
      }),
    )

    act(() => {
      result.current.selectPenaltyWinner('away')
    })

    expect(onSave).not.toHaveBeenCalled()
  })

  it('só liga o check na confirmação que chega depois da montagem, e a edição o desliga', () => {
    const { result, rerender } = renderHook(
      ({ confirmedSeq }) =>
        useMatchCard({ match: makeMatch(), prediction: makePrediction(), confirmedSeq }),
      { initialProps: { confirmedSeq: 2 } },
    )
    expect(result.current.justSaved).toBe(false)

    rerender({ confirmedSeq: 3 })
    expect(result.current.justSaved).toBe(true)

    act(() => {
      result.current.updateHome('4')
    })
    expect(result.current.justSaved).toBe(false)
  })

  it('a recusa devolve o placar salvo, e o rascunho que continua guardado fica', () => {
    const prediction = makePrediction()
    const { result, rerender } = renderHook(
      ({ rollbackSeq, hasDraft }) =>
        useMatchCard({ match: makeMatch(), prediction, rollbackSeq, hasDraft }),
      { initialProps: { rollbackSeq: 0, hasDraft: true } },
    )
    act(() => {
      result.current.updateHome('4')
    })

    rerender({ rollbackSeq: 1, hasDraft: true })
    expect(result.current.home).toBe('4')

    rerender({ rollbackSeq: 2, hasDraft: false })
    expect(result.current.home).toBe('1')
    expect(result.current.status).toBe('saved')
  })

  it('updateAway correctly updates state and clears penalty winner if leaving draw', () => {
    const match = makeMatch({ decides_on_penalties: true })
    const prediction = makePrediction({
      predicted_home_score: 1,
      predicted_away_score: 1,
      predicted_penalty_winner: 'home',
    })
    const onDraftChange = vi.fn()
    const onPenaltyDraftChange = vi.fn()

    const { result } = renderHook(() =>
      useMatchCard({
        match,
        prediction,
        onDraftChange,
        onPenaltyDraftChange,
      }),
    )

    act(() => {
      result.current.updateAway('2')
    })

    expect(result.current.away).toBe('2')
    expect(onDraftChange).toHaveBeenCalledWith('match-1', '1', '2')
    expect(result.current.penaltyWinner).toBeNull()
    expect(onPenaltyDraftChange).toHaveBeenCalledWith('match-1', null)
  })

  it('selectOutcome clears penaltyWinner when changing from draw to definitive outcome', async () => {
    const match = makeMatch({ decides_on_penalties: true })
    const prediction = makePrediction({
      predicted_home_score: 1,
      predicted_away_score: 1,
      predicted_penalty_winner: 'home',
    })
    const onPenaltyDraftChange = vi.fn()

    const { result } = renderHook(() =>
      useMatchCard({
        match,
        prediction,
        onPenaltyDraftChange,
      }),
    )

    await act(async () => {
      await result.current.selectOutcome('home')
    })

    expect(result.current.penaltyWinner).toBeNull()
    expect(onPenaltyDraftChange).toHaveBeenCalledWith('match-1', null)
  })
})
