import { useState } from 'react'
import type { QueryClient } from '@tanstack/react-query'
import { DEFAULT_GROUP_PICKS_ROUND, groupPredictionsQueryKey } from '../../lib/groupPredictions'
import type { Match } from '../MatchCard/types'
import type { GroupPicksResponse } from './useGroupPicksTab'

export function resolveDefaultRoundFromMatches(
  matches: Match[],
  defaultRound: string | null | undefined,
): string | undefined {
  const rounds = [...new Set(matches.map((m) => m.round))]
  if (rounds.length === 0) return undefined
  if (defaultRound != null && rounds.includes(defaultRound)) return defaultRound
  return rounds[rounds.length - 1]
}

export function resolveDefaultRoundIndex(
  matches: Match[],
  defaultRound: string | null | undefined,
): number {
  const rounds = [...new Set(matches.map((m) => m.round))]
  if (rounds.length === 0) return 0
  if (defaultRound != null) {
    const idx = rounds.indexOf(defaultRound)
    return idx >= 0 ? idx : rounds.length - 1
  }
  return rounds.length - 1
}

export function initialRoundForMatches(
  data: { matches: Match[]; default_round: string | null } | undefined,
): string {
  if (!data) return DEFAULT_GROUP_PICKS_ROUND
  return (
    resolveDefaultRoundFromMatches(data.matches, data.default_round) ?? DEFAULT_GROUP_PICKS_ROUND
  )
}

export function hasRoundMismatch(
  data: GroupPicksResponse | null | undefined,
  selectedRound: string | undefined,
  matchesSettled: boolean,
): boolean {
  if (!matchesSettled || !selectedRound || typeof data?.round !== 'string') return false
  return data.round !== selectedRound
}

export function resolveRequestedRound(opts: {
  queryClient: QueryClient
  groupId: string
  activeSelection: string | null
  activeInitialRound: string
  pinnedRound: string | undefined
  selectedRound: string | undefined
  matchesSettled: boolean
}): string {
  const {
    queryClient,
    groupId,
    activeSelection,
    activeInitialRound,
    pinnedRound,
    selectedRound,
    matchesSettled,
  } = opts
  const initialCached = queryClient.getQueryData<GroupPicksResponse>(
    groupPredictionsQueryKey(groupId, activeInitialRound),
  )
  // Em mixed-deploy (API antiga sem campo `round`), a primeira resposta já traz todas as rodadas.
  if (initialCached !== undefined && initialCached.round === undefined) {
    return activeInitialRound
  }
  if (activeSelection !== null) return activeSelection
  if (
    activeInitialRound === DEFAULT_GROUP_PICKS_ROUND &&
    initialCached &&
    typeof initialCached.round === 'string'
  ) {
    const mismatch = selectedRound && hasRoundMismatch(initialCached, selectedRound, matchesSettled)
    return mismatch ? selectedRound : (pinnedRound ?? initialCached.round)
  }
  return activeInitialRound
}

function buildPinnedEntry(
  scope: string,
  data: { matches: Match[]; default_round: string | null } | undefined,
) {
  if (!data || data.matches.length === 0) return null
  const round = resolveDefaultRoundFromMatches(data.matches, data.default_round)
  if (round === undefined) return null
  return { scope, index: resolveDefaultRoundIndex(data.matches, data.default_round), round }
}

export function useScopedRoundState(
  scope: string,
  matchesData: { matches: Match[]; default_round: string | null } | undefined,
  matchesSettled: boolean,
) {
  const [initialRoundState] = useState<{ scope: string; round: string }>(() => ({
    scope,
    round: initialRoundForMatches(matchesData),
  }))
  const [pinnedDefault, setPinnedDefault] = useState<{
    scope: string
    index: number
    round: string
  } | null>(() => buildPinnedEntry(scope, matchesData))
  const [roundSelection, setRoundSelection] = useState<{ scope: string; round: string | null }>({
    scope,
    round: null,
  })
  const [manualRoundIndex, setManualRoundIndex] = useState<{
    scope: string
    index: number | null
  }>({ scope, index: null })

  if (matchesSettled && pinnedDefault?.scope !== scope) {
    const nextPinned = buildPinnedEntry(scope, matchesData)
    if (nextPinned) setPinnedDefault(nextPinned)
  }

  const activePinned = pinnedDefault?.scope === scope ? pinnedDefault : null
  const defaultRoundIndex =
    activePinned?.index ??
    (matchesData ? resolveDefaultRoundIndex(matchesData.matches, matchesData.default_round) : 0)
  const roundIndex =
    manualRoundIndex.scope === scope && manualRoundIndex.index !== null
      ? manualRoundIndex.index
      : defaultRoundIndex

  const setRoundIndex = (next: number | ((current: number) => number)) => {
    setManualRoundIndex((prev) => {
      const base = prev.scope === scope && prev.index !== null ? prev.index : defaultRoundIndex
      return { scope, index: typeof next === 'function' ? next(base) : next }
    })
  }

  return {
    roundIndex,
    setRoundIndex,
    activePinned,
    activeInitialRound:
      initialRoundState.scope === scope
        ? initialRoundState.round
        : initialRoundForMatches(matchesData),
    activeSelection: roundSelection.scope === scope ? roundSelection.round : null,
    selectRound: (round: string) => setRoundSelection({ scope, round }),
  }
}

export function deriveTabStatus(opts: {
  matchesPending: boolean
  matchesError: string | null
  picksPending: boolean
  picksError: string | null
  roundMismatch: boolean
  hasSelection: boolean
}) {
  const { matchesPending, matchesError, picksPending, picksError, roundMismatch, hasSelection } =
    opts
  const picksLoading = (picksPending || roundMismatch) && !picksError
  const loading = matchesPending || (!hasSelection && picksLoading)
  return {
    loading,
    roundLoading: !loading && picksLoading,
    error: matchesError ?? picksError,
  }
}
