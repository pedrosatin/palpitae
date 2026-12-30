import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef } from 'react'
import { useMatchRounds } from '../../hooks/useMatchRounds'
import { useNow } from '../../hooks/useNow'
import {
  competitionMatchesQueryOptions,
  matchesQueryErrorMessage,
} from '../../lib/competitionMatches'
import {
  DEFAULT_GROUP_PICKS_ROUND,
  fetchGroupPredictions,
  groupPredictionsLegacyKey,
  groupPredictionsQueryKey,
  groupPredictionsQueryOptions,
  readFreshLegacyGroupPredictions,
} from '../../lib/groupPredictions'
import type { GroupMember, OpenPickers } from '../../lib/groupReminder'
import { isMatchLocked } from '../../lib/predictionDrafts'
import type { Match } from '../MatchCard/types'
import {
  deriveTabStatus,
  hasRoundMismatch,
  resolveRequestedRound,
  useScopedRoundState,
} from './groupPicksRoundState'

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

function useRevealRetry(opts: {
  groupId: string
  requestedRound: string
  predictionsVisibility: string
  roundMatches: Match[]
  picks: GroupPicksResponse | null
  now: number
}) {
  const { groupId, requestedRound, predictionsVisibility, roundMatches, picks, now } = opts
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
    void queryClient.invalidateQueries({
      queryKey: groupPredictionsQueryKey(groupId, requestedRound),
    })
  }, [unrevealed, now, groupId, requestedRound, queryClient])
}

async function loadGroupPicksRound(
  queryClient: ReturnType<typeof useQueryClient>,
  groupId: string,
  requestedRound: string,
  signal?: AbortSignal,
): Promise<GroupPicksResponse> {
  const data = await fetchGroupPredictions<GroupPicksResponse>(groupId, requestedRound, signal)
  if (data.round === undefined) {
    queryClient.setQueryData(groupPredictionsLegacyKey(groupId), data)
  } else {
    queryClient.removeQueries({ queryKey: groupPredictionsLegacyKey(groupId), exact: true })
    if (requestedRound === DEFAULT_GROUP_PICKS_ROUND && typeof data.round === 'string') {
      queryClient.setQueryData(groupPredictionsQueryKey(groupId, data.round), data)
    }
  }
  return data
}

export function useGroupPicksTab(
  groupId: string,
  competitionId: string,
  predictionsVisibility: string,
) {
  const queryClient = useQueryClient()
  const scope = `${groupId}:${competitionId}`
  const matchesQuery = useQuery(competitionMatchesQueryOptions(competitionId))
  const matches = matchesQuery.data?.matches ?? []
  const matchesSettled = Boolean(matchesQuery.data && !matchesQuery.isFetching)

  const { state, roundIndex, effectiveRoundKey, setRoundIndex, recordPicksResponse } =
    useScopedRoundState(scope, matchesQuery.data, matchesSettled)

  const rounds = useMatchRounds(matches, roundIndex, setRoundIndex, {
    prev: 'click_group_picks_rodada_anterior',
    next: 'click_group_picks_proxima_rodada',
  })

  const requestedRound = resolveRequestedRound(state, effectiveRoundKey)
  const readLegacy = () => {
    const entry = readFreshLegacyGroupPredictions<GroupPicksResponse>(queryClient, groupId)
    return entry && entry.data.round === undefined ? entry : undefined
  }
  const picksQuery = useQuery({
    ...groupPredictionsQueryOptions<GroupPicksResponse>(groupId, requestedRound),
    initialData: () => readLegacy()?.data,
    initialDataUpdatedAt: () => readLegacy()?.updatedAt,
    queryFn: ({ signal }) => loadGroupPicksRound(queryClient, groupId, requestedRound, signal),
  })

  const rawPicks = picksQuery.data ?? null
  if (rawPicks) {
    recordPicksResponse(rawPicks)
  }

  const roundMismatch = hasRoundMismatch(rawPicks, rounds.selectedRound, matchesSettled)
  const picks = roundMismatch ? null : rawPicks

  const matchesError = matchesQueryErrorMessage(matchesQuery.error, matchesQuery.isError)
  const picksError = !picks && picksQuery.isError ? picksQuery.error.message : null
  const { loading, roundLoading, error } = deriveTabStatus({
    matchesPending: matchesQuery.isPending,
    matchesSettled,
    matchesError,
    picksPending: picksQuery.isPending,
    picksError,
    roundMismatch,
    hasInitialized: state.initialized,
    hasNavigated: state.hasNavigated,
  })

  const now = useNow(
    TICK_MS,
    rounds.roundMatches.map((m) => m.start_time),
  )

  useRevealRetry({
    groupId,
    requestedRound,
    predictionsVisibility,
    roundMatches: rounds.roundMatches,
    picks,
    now,
  })

  function retry() {
    if (matchesQuery.isError) void matchesQuery.refetch()
    if (picksQuery.isError) void picksQuery.refetch()
  }

  return {
    ...rounds,
    picks,
    loading,
    roundLoading,
    error,
    matchesError,
    retry,
    retrying: matchesQuery.isFetching || picksQuery.isFetching,
    matches,
    now,
    setRoundIndex,
  }
}
