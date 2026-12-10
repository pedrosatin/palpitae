import { queryOptions } from '@tanstack/react-query'
import { buildApiUrl } from '../config'
import type { Match } from '../components/MatchCard/types'
import { apiFetch, CONNECTION_ERROR, readApiError } from './api'
import { isListOf, isRecord, UNEXPECTED_RESPONSE } from './responseShape'

export type DoubleMatchPick = { round: string; match_id: string; locked: boolean }

export type DoubleMatchCardState = { locked: boolean }

export type DoubleMatchRoundState = {
  match: Match | undefined
  locked: boolean
  options: Match[]
  pending: boolean
  error: string | null
  choose: (matchId: string | null) => void
}

export const DOUBLE_MATCH_SAVE_ERROR = 'Não deu para salvar o jogo em dobro.'

export function doubleMatchQueryKey(groupId: string) {
  return ['double-matches', groupId] as const
}

export async function fetchDoubleMatches(groupId: string): Promise<DoubleMatchPick[]> {
  const res = await apiFetch(
    buildApiUrl('/predictions/double', new URLSearchParams({ group_id: groupId })),
  )
  if (!res.ok) throw new Error('Erro ao carregar o jogo em dobro')
  const data: unknown = await res.json()
  if (!isRecord(data) || !isListOf(data.double_matches, { round: 'string', match_id: 'string' })) {
    throw new Error(UNEXPECTED_RESPONSE)
  }
  return data.double_matches as DoubleMatchPick[]
}

export function doubleMatchesQueryOptions(groupId: string, enabled = true) {
  return queryOptions({
    queryKey: doubleMatchQueryKey(groupId),
    queryFn: () => fetchDoubleMatches(groupId),
    enabled,
  })
}

export async function saveDoubleMatch(
  groupId: string,
  matchId: string,
  remove: boolean,
): Promise<void> {
  const res = await (
    remove
      ? apiFetch(
          buildApiUrl(
            '/predictions/double',
            new URLSearchParams({ group_id: groupId, match_id: matchId }),
          ),
          { method: 'DELETE' },
        )
      : apiFetch(buildApiUrl('/predictions/double'), {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ group_id: groupId, match_id: matchId }),
        })
  ).catch(() => {
    throw new Error(CONNECTION_ERROR)
  })
  if (!res.ok) throw new Error(await readApiError(res, DOUBLE_MATCH_SAVE_ERROR))
}

export function applyDoubleMatchChange(
  picks: DoubleMatchPick[],
  round: string,
  matchId: string,
  remove: boolean,
): DoubleMatchPick[] {
  const others = picks.filter((p) => p.round !== round)
  return remove ? others : [...others, { round, match_id: matchId, locked: false }]
}
