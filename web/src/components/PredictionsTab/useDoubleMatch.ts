import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { trackEvent } from '../../analytics/ga'
import {
  applyDoubleMatchChange,
  doubleMatchesQueryOptions,
  doubleMatchQueryKey,
  saveDoubleMatch,
  type DoubleMatchCardState,
  type DoubleMatchPick,
  type DoubleMatchRoundState,
} from '../../lib/doubleMatch'
import { isMatchLocked } from '../../lib/predictionDrafts'
import type { Match } from '../MatchCard/types'

type Change = { match: Match; remove: boolean }

export function useDoubleMatch(
  groupId: string,
  roundMatches: Match[],
  now: number,
  enabled = true,
) {
  const queryClient = useQueryClient()
  const query = useQuery(doubleMatchesQueryOptions(groupId, enabled))
  const [error, setError] = useState<{ round: string; message: string } | null>(null)
  const mutation = useMutation({
    mutationFn: ({ match, remove }: Change) => saveDoubleMatch(groupId, match.id, remove),
    onMutate: () => setError(null),
    onSuccess: (_data, { match, remove }) => {
      queryClient.setQueryData<DoubleMatchPick[]>(doubleMatchQueryKey(groupId), (picks) =>
        applyDoubleMatchChange(picks ?? [], match.round, match.id, remove),
      )
    },
    onError: (e: Error, { match }) => {
      setError({ round: match.round, message: e.message })
      void queryClient.invalidateQueries({ queryKey: doubleMatchQueryKey(groupId) })
    },
  })

  const round = roundMatches[0]?.round
  const pick = query.data?.find((p) => p.round === round)
  const pickedMatch = pick ? roundMatches.find((m) => m.id === pick.match_id) : undefined
  const roundLocked = Boolean(
    pick && (pick.locked || (pickedMatch && isMatchLocked(pickedMatch, undefined, now))),
  )
  const options = roundLocked ? [] : roundMatches.filter((m) => !isMatchLocked(m, undefined, now))

  const choose = (matchId: string | null) => {
    if (mutation.isPending) return
    const target = matchId ? options.find((m) => m.id === matchId) : pickedMatch
    if (!target || (matchId !== null && matchId === pickedMatch?.id)) return
    const remove = matchId === null
    trackEvent('click_matchcard_jogo_em_dobro', {
      match_id: target.id,
      action: remove ? 'remover' : pick ? 'trocar' : 'escolher',
    })
    mutation.mutate({ match: target, remove })
  }

  const roundState: DoubleMatchRoundState = {
    match: pickedMatch,
    locked: roundLocked,
    options,
    pending: mutation.isPending,
    error: error && error.round === round ? error.message : null,
    choose,
  }

  const cardState = (match: Match): DoubleMatchCardState | undefined =>
    enabled && query.isSuccess && pick?.match_id === match.id
      ? { locked: roundLocked }
      : undefined

  return { ready: enabled && query.isSuccess, roundState, cardState }
}
