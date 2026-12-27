import { waitFor, act } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { usePredictionsTab } from './usePredictionsTab'
import * as ga from '../../analytics/ga'
import { groupPredictionsQueryKey } from '../../lib/groupPredictions'
import { groupsListQueryKey } from '../../lib/groupsList'
import { makeMatch } from '../matchFixtures'
import { createTestQueryClient, renderHookWithQuery as renderHook } from '../../test-utils'

vi.mock('../../analytics/ga', () => ({
  trackEvent: vi.fn(),
}))

const mockTrackEvent = vi.mocked(ga.trackEvent)

function mockFetch(
  matches: ReturnType<typeof makeMatch>[],
  predictions: any[] = [],
  groups: any[] = [],
  defaultRound: string | null = null,
) {
  vi.spyOn(globalThis, 'fetch').mockImplementation((url) => {
    const u = url.toString()
    if (u.includes('/matches')) {
      return Promise.resolve(
        new Response(JSON.stringify({ matches, default_round: defaultRound }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
    }
    if (u.includes('/predictions?group_id')) {
      return Promise.resolve(
        new Response(JSON.stringify({ predictions }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
    }
    if (u.includes('/groups')) {
      return Promise.resolve(
        new Response(JSON.stringify({ groups }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
    }
    if (u.includes('/predictions/bulk')) {
      return Promise.resolve(
        new Response(JSON.stringify({ saved: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
    }
    if (u.includes('/predictions/import')) {
      return Promise.resolve(
        new Response(JSON.stringify({ imported: 1, locked_skipped: 0 }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
    }
    return Promise.reject(new Error(`Unhandled request: ${u}`))
  })
}

describe('usePredictionsTab', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    mockTrackEvent.mockClear()
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('fetches matches and predictions and sets up rounds', async () => {
    const matches = [
      makeMatch({ id: 'm1', round: '1', status: 'scheduled' }),
      makeMatch({ id: 'm2', round: '2', status: 'scheduled' }),
    ]
    const preds = [
      {
        id: 'p1',
        match_id: 'm1',
        predicted_home_score: 1,
        predicted_away_score: 0,
        locked: 0,
        updated_at: new Date().toISOString(),
        points_awarded: 0,
      },
    ]
    mockFetch(matches, preds, [], '1')

    const { result } = renderHook(() => usePredictionsTab('g1', 'c1'))

    expect(result.current.loading).toBe(true)

    await waitFor(() => {
      expect(result.current.loading).toBe(false)
    })

    expect(result.current.matches).toHaveLength(2)
    expect(result.current.predictions.size).toBe(1)
    expect(result.current.predictions.get('m1')?.predicted_home_score).toBe(1)
    expect(result.current.roundKeys).toEqual(['1', '2'])
    expect(result.current.selectedRound).toBe('1')
  })

  it('navigates between rounds', async () => {
    const matches = [
      makeMatch({ id: 'm1', round: '1', status: 'scheduled' }),
      makeMatch({ id: 'm2', round: '2', status: 'scheduled' }),
    ]
    mockFetch(matches, [], [], '1')
    const { result } = renderHook(() => usePredictionsTab('g1', 'c1'))

    await waitFor(() => expect(result.current.loading).toBe(false))

    expect(result.current.selectedRound).toBe('1')

    act(() => {
      result.current.next()
    })

    expect(result.current.selectedRound).toBe('2')
    expect(mockTrackEvent).toHaveBeenCalledWith('click_predictions_proxima_rodada', { round: '2' })

    act(() => {
      result.current.prev()
    })

    expect(result.current.selectedRound).toBe('1')
    expect(mockTrackEvent).toHaveBeenCalledWith('click_predictions_rodada_anterior', { round: '1' })
  })

  it('handles draft changes and saving', async () => {
    const matches = [makeMatch({ id: 'm1', round: '1', status: 'scheduled' })]
    mockFetch(matches, [], [], '1')
    const queryClient = createTestQueryClient()
    queryClient.setQueryData(groupsListQueryKey('u1'), { groups: [], matched_invite_group_id: null })
    queryClient.setQueryData(groupPredictionsQueryKey('g1'), {
      self_user_id: 'u1',
      members: [],
      predictions: [],
    })
    const { result } = renderHook(() => usePredictionsTab('g1', 'c1'), { queryClient })

    await waitFor(() => expect(result.current.loading).toBe(false))

    expect(result.current.saveState).toMatchObject({ label: 'Nenhum palpite novo', canSave: false })

    act(() => {
      result.current.handleDraftChange('m1', '2', '1')
    })

    expect(result.current.saveState).toMatchObject({ label: 'Salvar 1 palpite', canSave: true })

    const saveSpy = vi.spyOn(globalThis, 'fetch')

    await act(async () => {
      await result.current.handleSaveAll()
    })

    expect(saveSpy).toHaveBeenCalledWith(
      expect.stringContaining('/predictions/bulk'),
      expect.objectContaining({
        method: 'PUT',
        body: JSON.stringify({
          group_id: 'g1',
          predictions: [
            {
              match_id: 'm1',
              predicted_home_score: 2,
              predicted_away_score: 1,
              predicted_penalty_winner: null,
              expected: { home_team_id: 'ht-1', away_team_id: 'at-1', revision: 0 },
            },
          ],
        }),
      }),
    )
    expect(mockTrackEvent).toHaveBeenCalledWith('click_predictions_salvar_todos', {
      count: 1,
      round: '1',
    })
    expect(queryClient.getQueryState(groupsListQueryKey('u1'))?.isInvalidated).toBe(true)
    expect(queryClient.getQueryState(groupPredictionsQueryKey('g1'))?.isInvalidated).toBe(true)
  })

  it('does not invalidate groups cache when bulk save fails', async () => {
    const matches = [makeMatch({ id: 'm1', round: '1', status: 'scheduled' })]
    mockFetch(matches, [], [], '1')
    const queryClient = createTestQueryClient()
    queryClient.setQueryData(groupsListQueryKey('u1'), { groups: [], matched_invite_group_id: null })
    const { result } = renderHook(() => usePredictionsTab('g1', 'c1'), { queryClient })

    await waitFor(() => expect(result.current.loading).toBe(false))

    act(() => {
      result.current.handleDraftChange('m1', '2', '1')
    })

    vi.spyOn(globalThis, 'fetch').mockImplementation((url) => {
      const u = url.toString()
      if (u.includes('/predictions/bulk')) {
        return Promise.resolve(
          new Response(JSON.stringify({ error: 'Falha ao salvar' }), {
            status: 500,
            headers: { 'Content-Type': 'application/json' },
          }),
        )
      }
      return Promise.reject(new Error(`Unhandled request: ${u}`))
    })

    await act(async () => {
      await result.current.handleSaveAll()
    })

    expect(result.current.bulkError).toBe('Falha ao salvar')
    expect(queryClient.getQueryState(groupsListQueryKey('u1'))?.isInvalidated).toBe(false)
  })

  it('handles import', async () => {
    mockFetch([], [], [{ id: 'g2', name: 'Other Group', competition_id: 'c1' }])
    const queryClient = createTestQueryClient()
    queryClient.setQueryData(groupsListQueryKey('u1'), { groups: [], matched_invite_group_id: null })
    const { result } = renderHook(() => usePredictionsTab('g1', 'c1'), { queryClient })

    await waitFor(() => {
      expect(result.current.loading).toBe(false)
      expect(result.current.otherGroups).toHaveLength(1)
    })

    expect(result.current.otherGroups).toEqual([
      { id: 'g2', name: 'Other Group', competition_id: 'c1' },
    ])

    act(() => {
      result.current.setImportSourceId('g2')
    })

    const fetchSpy = vi.spyOn(globalThis, 'fetch')

    await act(async () => {
      await result.current.handleImport()
    })

    expect(fetchSpy).toHaveBeenCalledWith(
      expect.stringContaining('/predictions/import'),
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
          source_group_id: 'g2',
          target_group_id: 'g1',
        }),
      }),
    )
    expect(result.current.importCompleted).toBe(true)
    expect(result.current.importedFromName).toBe('Other Group')
    expect(result.current.importFeedback).toBeNull()
    expect(queryClient.getQueryState(groupsListQueryKey('u1'))?.isInvalidated).toBe(true)
  })

  it('o envio inclui adiado com horário passado como último pendente e invalida groups', async () => {
    const past = new Date(Date.now() - 3_600_000).toISOString()
    const matches = [
      makeMatch({
        id: 'm-postponed',
        round: '2',
        status: 'scheduled',
        start_time: past,
        postponed: 1,
      }),
    ]
    mockFetch(matches, [], [], '2')
    const queryClient = createTestQueryClient()
    queryClient.setQueryData(groupsListQueryKey('u1'), { groups: [], matched_invite_group_id: null })
    const { result } = renderHook(() => usePredictionsTab('g1', 'c1'), { queryClient })

    await waitFor(() => expect(result.current.loading).toBe(false))

    act(() => {
      result.current.handleDraftChange('m-postponed', '0', '0')
    })
    expect(result.current.saveState.label).toBe('Salvar 1 palpite')

    const saveSpy = vi.spyOn(globalThis, 'fetch')
    await act(async () => {
      await result.current.handleSaveAll()
    })

    expect(saveSpy).toHaveBeenCalledWith(
      expect.stringContaining('/predictions/bulk'),
      expect.objectContaining({
        method: 'PUT',
        body: JSON.stringify({
          group_id: 'g1',
          predictions: [
            {
              match_id: 'm-postponed',
              predicted_home_score: 0,
              predicted_away_score: 0,
              predicted_penalty_winner: null,
              expected: { home_team_id: 'ht-1', away_team_id: 'at-1', revision: 0 },
            },
          ],
        }),
      }),
    )
    expect(queryClient.getQueryState(groupsListQueryKey('u1'))?.isInvalidated).toBe(true)
  })

  it('o envio ignora adiado com locked_at', async () => {
    const past = new Date(Date.now() - 3_600_000).toISOString()
    const matches = [
      makeMatch({
        id: 'm-locked-postponed',
        round: '2',
        status: 'scheduled',
        start_time: past,
        postponed: 1,
        locked_at: past,
      }),
    ]
    mockFetch(matches, [], [], '2')
    const queryClient = createTestQueryClient()
    queryClient.setQueryData(groupsListQueryKey('u1'), { groups: [], matched_invite_group_id: null })
    const { result } = renderHook(() => usePredictionsTab('g1', 'c1'), { queryClient })

    await waitFor(() => expect(result.current.loading).toBe(false))

    act(() => {
      result.current.handleDraftChange('m-locked-postponed', '1', '0')
    })
    expect(result.current.saveState.canSave).toBe(false)

    const saveSpy = vi.spyOn(globalThis, 'fetch')
    await act(async () => {
      await result.current.handleSaveAll()
    })
    expect(saveSpy).not.toHaveBeenCalledWith(
      expect.stringContaining('/predictions/bulk'),
      expect.anything(),
    )
    expect(queryClient.getQueryState(groupsListQueryKey('u1'))?.isInvalidated).toBe(false)
  })

  it('refetch das partidas não volta a rodada escolhida para a padrão', async () => {
    const matches = [
      makeMatch({ id: 'm1', round: '1', status: 'scheduled' }),
      makeMatch({ id: 'm2', round: '2', status: 'scheduled' }),
    ]
    mockFetch(matches, [], [], '1')
    const { result, queryClient } = renderHook(() => usePredictionsTab('g1', 'c1'))

    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.selectedRound).toBe('1')

    act(() => {
      result.current.next()
    })
    expect(result.current.selectedRound).toBe('2')

    mockFetch([matches[0], { ...matches[1], status: 'live' }], [], [], '1')
    await act(async () => {
      await queryClient.invalidateQueries({ queryKey: ['matches', 'c1'] })
    })
    await waitFor(() => expect(result.current.matches[1].status).toBe('live'))

    expect(result.current.selectedRound).toBe('2')
  })

  it('com cache velho, a rodada padrão vem da resposta nova', async () => {
    const matches = [
      makeMatch({ id: 'm1', round: '1', status: 'scheduled' }),
      makeMatch({ id: 'm2', round: '2', status: 'scheduled' }),
    ]
    const queryClient = createTestQueryClient()
    queryClient.setQueryData(
      ['matches', 'c1'],
      { matches, default_round: '1' },
      { updatedAt: Date.now() - 60_000 },
    )
    mockFetch([matches[0], { ...matches[1], status: 'live' }], [], [], '2')
    const { result } = renderHook(() => usePredictionsTab('g1', 'c1'), { queryClient })

    await waitFor(() => expect(result.current.matches[1]?.status).toBe('live'))
    expect(result.current.selectedRound).toBe('2')
  })

  it('aplica ?rodada= só na primeira carga e o refetch mantém a rodada escolhida', async () => {
    const matches = [
      makeMatch({ id: 'm1', round: '1', status: 'scheduled' }),
      makeMatch({ id: 'm2', round: '2', status: 'scheduled' }),
    ]
    mockFetch(matches, [], [], '1')
    const onApplied = vi.fn()
    const { result, queryClient } = renderHook(() =>
      usePredictionsTab('g1', 'c1', undefined, '2', onApplied),
    )

    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.selectedRound).toBe('2')
    expect(onApplied).toHaveBeenCalledTimes(1)

    act(() => {
      result.current.prev()
    })
    expect(result.current.selectedRound).toBe('1')

    mockFetch([matches[0], { ...matches[1], status: 'live' }], [], [], '1')
    await act(async () => {
      await queryClient.refetchQueries({ queryKey: ['matches', 'c1'] })
    })
    await waitFor(() => expect(result.current.matches[1].status).toBe('live'))

    expect(result.current.selectedRound).toBe('1')
    expect(onApplied).toHaveBeenCalledTimes(1)
  })
})
