import { useState } from 'react'
import { DEFAULT_GROUP_PICKS_ROUND } from '../../lib/groupPredictions'
import type { Match } from '../MatchCard/types'
import type { GroupPicksResponse } from './useGroupPicksTab'

export type GroupPicksApiMode = 'unknown' | 'scoped' | 'legacy'

export interface ScopedPicksState {
  scope: string
  initialParam: string
  selectedRoundKey: string | null
  resolvedDefaultRound: string | null
  apiMode: GroupPicksApiMode
  hasNavigated: boolean
}

export function resolveDefaultRoundFromMatches(
  matches: Match[],
  defaultRound: string | null | undefined,
): string | undefined {
  const rounds = [...new Set(matches.map((m) => m.round))]
  if (rounds.length === 0) return undefined
  if (defaultRound != null && rounds.includes(defaultRound)) return defaultRound
  return rounds[rounds.length - 1]
}

export function hasRoundMismatch(
  data: GroupPicksResponse | null | undefined,
  selectedRound: string | undefined,
  matchesSettled: boolean,
): boolean {
  if (!matchesSettled || !selectedRound || typeof data?.round !== 'string') return false
  return data.round !== selectedRound
}

function createScopedState(
  scope: string,
  matchesData: { matches: Match[]; default_round: string | null } | undefined,
  matchesSettled: boolean,
): ScopedPicksState {
  const settledRound =
    matchesSettled && matchesData
      ? (resolveDefaultRoundFromMatches(matchesData.matches, matchesData.default_round) ?? null)
      : null
  return {
    scope,
    initialParam: settledRound ?? DEFAULT_GROUP_PICKS_ROUND,
    selectedRoundKey: settledRound,
    resolvedDefaultRound: null,
    apiMode: 'unknown',
    hasNavigated: false,
  }
}

export function resolveEffectiveRoundKey(opts: {
  selectedRoundKey: string | null
  roundKeys: string[]
  matches: Match[]
  defaultRound: string | null | undefined
  matchesSettled: boolean
}): string | undefined {
  const { selectedRoundKey, roundKeys, matches, defaultRound, matchesSettled } = opts
  if (selectedRoundKey !== null && roundKeys.includes(selectedRoundKey)) {
    return selectedRoundKey
  }
  if (!matchesSettled) return selectedRoundKey ?? undefined
  return resolveDefaultRoundFromMatches(matches, defaultRound)
}

export function resolveRequestedRound(
  state: ScopedPicksState,
  effectiveRoundKey: string | undefined,
): string {
  if (state.apiMode === 'legacy') return state.initialParam
  if (state.apiMode === 'scoped') {
    return (
      effectiveRoundKey ??
      state.selectedRoundKey ??
      state.resolvedDefaultRound ??
      state.initialParam
    )
  }
  return state.hasNavigated && effectiveRoundKey ? effectiveRoundKey : state.initialParam
}

function syncRoundState(opts: {
  state: ScopedPicksState
  scope: string
  matchesData: { matches: Match[]; default_round: string | null } | undefined
  matchesSettled: boolean
  roundKeys: string[]
}): ScopedPicksState | null {
  const { state, scope, matchesData, matchesSettled, roundKeys } = opts
  if (state.scope !== scope) {
    return createScopedState(scope, matchesData, matchesSettled)
  }
  if (!matchesSettled || roundKeys.length === 0) return null
  const missing = state.selectedRoundKey !== null && !roundKeys.includes(state.selectedRoundKey)
  if (state.selectedRoundKey !== null && !missing) return null
  const nextRound =
    resolveDefaultRoundFromMatches(matchesData?.matches ?? [], matchesData?.default_round) ?? null
  return nextRound !== state.selectedRoundKey ? { ...state, selectedRoundKey: nextRound } : null
}

function applyPicksMode(
  prev: ScopedPicksState,
  scope: string,
  data: GroupPicksResponse,
): ScopedPicksState {
  if (prev.scope !== scope || prev.apiMode !== 'unknown') return prev
  return {
    ...prev,
    apiMode: data.round === undefined ? 'legacy' : 'scoped',
    resolvedDefaultRound: typeof data.round === 'string' ? data.round : null,
  }
}

export function useScopedRoundState(
  scope: string,
  matchesData: { matches: Match[]; default_round: string | null } | undefined,
  matchesSettled: boolean,
) {
  const [state, setState] = useState<ScopedPicksState>(() =>
    createScopedState(scope, matchesData, matchesSettled),
  )

  const matches = matchesData?.matches ?? []
  const roundKeys = [...new Set(matches.map((m) => m.round))]
  const synced = syncRoundState({ state, scope, matchesData, matchesSettled, roundKeys })
  const current = synced ?? state
  if (synced) setState(synced)

  const effectiveRoundKey = resolveEffectiveRoundKey({
    selectedRoundKey: current.selectedRoundKey,
    roundKeys,
    matches,
    defaultRound: matchesData?.default_round,
    matchesSettled,
  })
  const foundIndex = effectiveRoundKey ? roundKeys.indexOf(effectiveRoundKey) : -1
  const roundIndex = foundIndex >= 0 ? foundIndex : 0

  function setRoundIndex(next: number | ((currentIndex: number) => number)) {
    const idx = typeof next === 'function' ? next(roundIndex) : next
    const target = roundKeys[idx]
    if (target === undefined) return
    setState((prev) => ({
      ...(prev.scope === scope ? prev : createScopedState(scope, matchesData, matchesSettled)),
      selectedRoundKey: target,
      hasNavigated: true,
    }))
  }

  function recordPicksResponse(data: GroupPicksResponse) {
    if (current.apiMode === 'unknown') {
      setState((prev) => applyPicksMode(prev, scope, data))
    }
  }

  return {
    state: current,
    roundIndex,
    effectiveRoundKey,
    setRoundIndex,
    recordPicksResponse,
  }
}

export function deriveTabStatus(opts: {
  matchesPending: boolean
  matchesSettled: boolean
  matchesError: string | null
  picksPending: boolean
  picksError: string | null
  roundMismatch: boolean
  hasPinnedRound: boolean
  hasNavigated: boolean
}) {
  const {
    matchesPending,
    matchesSettled,
    matchesError,
    picksPending,
    picksError,
    roundMismatch,
    hasPinnedRound,
    hasNavigated,
  } = opts
  const waitingInitialRound = !matchesSettled && !hasPinnedRound && !matchesError
  const picksLoading = (picksPending || roundMismatch) && !picksError
  const loading = matchesPending || waitingInitialRound || (!hasNavigated && picksLoading)
  return {
    loading,
    roundLoading: !loading && picksLoading,
    error: matchesError ?? picksError,
  }
}
