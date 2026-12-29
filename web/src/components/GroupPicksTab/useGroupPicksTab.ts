import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { useMatchRounds } from '../../hooks/useMatchRounds'
import { useNow } from '../../hooks/useNow'
import {
  competitionMatchesQueryOptions,
  matchesQueryErrorMessage,
} from '../../lib/competitionMatches'
import {
  DEFAULT_GROUP_PICKS_ROUND,
  groupPredictionsQueryKey,
  groupPredictionsQueryOptions,
} from '../../lib/groupPredictions'
import type { GroupMember, OpenPickers } from '../../lib/groupReminder'
import { isMatchLocked } from '../../lib/predictionDrafts'
import type { Match } from '../MatchCard/types'

const TICK_MS = 30_000

const REVEAL_RETRY_MS = 5 * 60_000

export interface MemberPrediction {
  match_id: string
  user_id: string
  user_display: string
  predicted_home_score: number
  predicted_away_score: number
  predicted_penalty_winner: 'home' | 'away' | null
  points_awarded: number
  classified_points?: number
  multiplier?: number
  predicted_classified?: 'home' | 'away' | null
  penalty_points: number
  locked: 0 | 1
}

export interface GroupPicksResponse {
  self_user_id: string
  round?: string | null
  members: GroupMember[]
  predictions: MemberPrediction[]
  open_pickers?: OpenPickers
}

/**
 * Diz se a resposta da API é de depois do travamento do jogo. A API calcula `locked`
 * com o relógio do servidor, e todos os palpites de um jogo vêm com o mesmo valor.
 * Um palpite com `locked` igual a 0 mostra que a resposta é de antes do travamento,
 * mesmo que o relógio local já tenha passado do horário de início. Sem palpite na
 * resposta, valem o status e o `locked_at` do jogo.
 */
export function serverConfirmsLock(match: Match, memberPicks: MemberPrediction[]): boolean {
  if (memberPicks.some((p) => p.locked !== 1)) return false
  return (
    memberPicks.length > 0 ||
    match.status === 'live' ||
    match.status === 'finished' ||
    Boolean(match.locked_at)
  )
}

/**
 * Jogos da rodada que já começaram pelo relógio local e que a última resposta da API
 * ainda trata como abertos, com palpite de `locked` 0 ou com a lista de quem palpitou
 * neles. Os palpites dos outros membros só chegam numa nova busca. Cada jogo vem como
 * `id@start_time`, e um jogo remarcado conta de novo no horário novo.
 */
function unrevealedStarts(
  roundMatches: Match[],
  picks: GroupPicksResponse | null,
  now: number,
): string[] {
  if (!picks) return []
  const openOnServer = new Set(
    picks.predictions.filter((p) => p.locked !== 1).map((p) => p.match_id),
  )
  for (const [matchId, userIds] of Object.entries(picks.open_pickers ?? {})) {
    if (userIds.length > 0) openOnServer.add(matchId)
  }
  return roundMatches
    .filter((m) => openOnServer.has(m.id) && isMatchLocked(m, undefined, now))
    .map((m) => `${m.id}@${m.start_time}`)
}

/** Palpites dos membros por jogo. A API já filtra pela regra de revelação. */
export function groupPredictionsByMatch(
  predictions: MemberPrediction[],
): Map<string, MemberPrediction[]> {
  const picksByMatch = new Map<string, MemberPrediction[]>()
  for (const p of predictions) {
    if (!picksByMatch.has(p.match_id)) picksByMatch.set(p.match_id, [])
    picksByMatch.get(p.match_id)!.push(p)
  }
  return picksByMatch
}

export function isMatchOpenForPicks(
  match: Match,
  memberPicks: MemberPrediction[],
  now: number,
): boolean {
  return !serverConfirmsLock(match, memberPicks) && !isMatchLocked(match, undefined, now)
}

export function pickersOfMatch(
  match: Match,
  openPickers: OpenPickers | undefined,
  members: GroupMember[],
  open: boolean,
): GroupMember[] | null {
  if (!openPickers || !open) return null
  const picked = new Set(openPickers[match.id])
  return members.filter((m) => picked.has(m.user_id))
}

function resolveDefaultRoundFromMatches(
  matches: Match[],
  defaultRound: string | null | undefined,
): string | undefined {
  const rounds = [...new Set(matches.map((m) => m.round))]
  if (rounds.length === 0) return undefined
  if (defaultRound != null && rounds.includes(defaultRound)) return defaultRound
  return rounds[rounds.length - 1]
}

function resolveDefaultRoundIndex(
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

function useRevealRetry(
  groupId: string,
  requestedRound: string,
  predictionsVisibility: string,
  roundMatches: Match[],
  picks: GroupPicksResponse | null,
  now: number,
) {
  const queryClient = useQueryClient()
  const firstRevealFetch = useRef(new Map<string, number>())
  const unrevealed =
    predictionsVisibility === 'hidden' ? unrevealedStarts(roundMatches, picks, now).join(',') : ''
  useEffect(() => {
    if (!unrevealed) return
    const firstFetch = firstRevealFetch.current
    const due = unrevealed
      .split(',')
      .map((key) => `${groupId}:${key}`)
      .filter((key) => now - (firstFetch.get(key) ?? now) < REVEAL_RETRY_MS)
    if (due.length === 0) return
    for (const key of due) if (!firstFetch.has(key)) firstFetch.set(key, now)
    queryClient.invalidateQueries({ queryKey: groupPredictionsQueryKey(groupId, requestedRound) })
  }, [unrevealed, now, groupId, requestedRound, queryClient])
}

function initialRoundForMatches(
  data: { matches: Match[]; default_round: string | null } | undefined,
): string {
  return data
    ? (resolveDefaultRoundFromMatches(data.matches, data.default_round) ??
        DEFAULT_GROUP_PICKS_ROUND)
    : DEFAULT_GROUP_PICKS_ROUND
}

export function useGroupPicksTab(
  groupId: string,
  competitionId: string,
  predictionsVisibility: string,
) {
  const queryClient = useQueryClient()
  const scope = `${groupId}:${competitionId}`
  const matchesQuery = useQuery(competitionMatchesQueryOptions(competitionId))

  const [initialRoundState, setInitialRoundState] = useState<{ scope: string; round: string }>(
    () => ({ scope, round: initialRoundForMatches(matchesQuery.data) }),
  )
  const [roundSelection, setRoundSelection] = useState<{ scope: string; round: string | null }>({
    scope,
    round: null,
  })
  const [hasLoadedPicks, setHasLoadedPicks] = useState<{ scope: string; loaded: boolean }>({
    scope,
    loaded: false,
  })
  const [manualRoundIndex, setManualRoundIndex] = useState<{
    scope: string
    index: number | null
  }>({ scope, index: null })

  const activeInitialRound =
    initialRoundState.scope === scope
      ? initialRoundState.round
      : initialRoundForMatches(matchesQuery.data)
  const activeSelection = roundSelection.scope === scope ? roundSelection.round : null
  const requestedRound = activeSelection ?? activeInitialRound
  const loadedInScope = hasLoadedPicks.scope === scope && hasLoadedPicks.loaded

  const picksQuery = useQuery(
    groupPredictionsQueryOptions<GroupPicksResponse>(groupId, requestedRound),
  )

  useEffect(() => {
    if (initialRoundState.scope !== scope) {
      setInitialRoundState({ scope, round: initialRoundForMatches(matchesQuery.data) })
      setRoundSelection({ scope, round: null })
      setHasLoadedPicks({ scope, loaded: false })
      setManualRoundIndex({ scope, index: null })
    }
  }, [scope, matchesQuery.data, initialRoundState.scope])

  const matches = matchesQuery.data?.matches ?? []
  const defaultRoundIndex = matchesQuery.data
    ? resolveDefaultRoundIndex(matchesQuery.data.matches, matchesQuery.data.default_round)
    : 0
  const roundIndex =
    manualRoundIndex.scope === scope && manualRoundIndex.index !== null
      ? manualRoundIndex.index
      : defaultRoundIndex

  const setRoundIndex = (next: number | ((current: number) => number)) => {
    setManualRoundIndex((prev) => {
      const base = prev.scope === scope && prev.index !== null ? prev.index : defaultRoundIndex
      const resolved = typeof next === 'function' ? next(base) : next
      return { scope, index: resolved }
    })
  }

  const {
    roundKeys,
    safeIndex,
    selectedRound,
    roundMatches,
    labelFor,
    knockoutRounds,
    prev: navPrev,
    next: navNext,
  } = useMatchRounds(matches, roundIndex, setRoundIndex, {
    prev: 'click_group_picks_rodada_anterior',
    next: 'click_group_picks_proxima_rodada',
  })

  const rawPicks = picksQuery.data ?? null
  const roundMismatch = Boolean(
    matchesQuery.data &&
    !matchesQuery.isFetching &&
    selectedRound &&
    rawPicks &&
    typeof rawPicks.round === 'string' &&
    rawPicks.round !== selectedRound,
  )
  const picks = roundMismatch ? null : rawPicks

  useEffect(() => {
    if (
      requestedRound === DEFAULT_GROUP_PICKS_ROUND &&
      rawPicks &&
      typeof rawPicks.round === 'string'
    ) {
      queryClient.setQueryData(groupPredictionsQueryKey(groupId, rawPicks.round), rawPicks)
    }
  }, [groupId, requestedRound, rawPicks, queryClient])

  useEffect(() => {
    if (roundMismatch && selectedRound && activeSelection !== selectedRound) {
      setRoundSelection({ scope, round: selectedRound })
    }
  }, [roundMismatch, selectedRound, activeSelection, scope])

  useEffect(() => {
    if (picks && !loadedInScope) {
      setHasLoadedPicks({ scope, loaded: true })
    }
  }, [picks, loadedInScope, scope])

  const matchesError = matchesQueryErrorMessage(matchesQuery.error, matchesQuery.isError)
  const picksError = !picks && picksQuery.isError ? picksQuery.error.message : null
  const picksLoading = (picksQuery.isPending || roundMismatch) && !picksError
  const loading = matchesQuery.isPending || (!loadedInScope && picksLoading)
  const roundLoading = !loading && picksLoading
  const error = matchesError ?? picksError

  const now = useNow(
    TICK_MS,
    roundMatches.map((m) => m.start_time),
  )

  useRevealRetry(groupId, requestedRound, predictionsVisibility, roundMatches, picks, now)

  function prev() {
    navPrev()
    const targetRound = roundKeys[Math.max(0, safeIndex - 1)]
    if (targetRound !== undefined) {
      setRoundSelection({ scope, round: targetRound })
    }
  }

  function next() {
    navNext()
    const targetRound = roundKeys[Math.min(roundKeys.length - 1, safeIndex + 1)]
    if (targetRound !== undefined) {
      setRoundSelection({ scope, round: targetRound })
    }
  }

  function selectRoundIndex(index: number) {
    setRoundIndex(index)
    const targetRound = roundKeys[index]
    if (targetRound !== undefined) {
      setRoundSelection({ scope, round: targetRound })
    }
  }

  function retry() {
    if (matchesQuery.isError) void matchesQuery.refetch()
    if (picksQuery.isError) void picksQuery.refetch()
  }

  return {
    picks,
    loading,
    roundLoading,
    error,
    matchesError,
    retry,
    retrying: matchesQuery.isFetching || picksQuery.isFetching,
    matches,
    now,
    roundKeys,
    safeIndex,
    selectedRound,
    roundMatches,
    labelFor,
    knockoutRounds,
    prev,
    next,
    setRoundIndex: selectRoundIndex,
  }
}
