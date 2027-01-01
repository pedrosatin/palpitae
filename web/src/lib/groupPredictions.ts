import { queryOptions, type QueryClient } from '@tanstack/react-query'
import { buildApiUrl } from '../config'
import { apiFetch } from './api'
import { isRecord, UNEXPECTED_RESPONSE } from './responseShape'

const GROUP_PREDICTIONS_STALE_TIME_MS = 30_000

const groupPredictionsQueryPrefix = ['groups', 'predictions'] as const

export const DEFAULT_GROUP_PICKS_ROUND = 'default'

export function groupPredictionsQueryKey(groupId: string, round?: string) {
  return round !== undefined
    ? (['groups', 'predictions', groupId, 'round', round] as const)
    : (['groups', 'predictions', groupId] as const)
}

export function groupPredictionsLegacyKey(groupId: string) {
  return ['groups', 'predictions', groupId, 'legacy'] as const
}

export function readFreshLegacyGroupPredictions<T>(
  queryClient: QueryClient,
  groupId: string,
): { data: T; updatedAt: number } | undefined {
  const state = queryClient.getQueryState<T>(groupPredictionsLegacyKey(groupId))
  if (state?.status !== 'success' || state.isInvalidated || !state.data) return undefined
  if (Date.now() - state.dataUpdatedAt >= GROUP_PREDICTIONS_STALE_TIME_MS) return undefined
  return { data: state.data, updatedAt: state.dataUpdatedAt }
}

export function fetchGroupPredictions<T>(
  groupId: string,
  round?: string,
  signal?: AbortSignal,
): Promise<T> {
  const params = new URLSearchParams({ group_id: groupId })
  if (round !== undefined) params.set('round', round)
  return apiFetch(
    buildApiUrl('/predictions/group', params),
    signal ? { signal } : undefined,
  ).then((res) => {
    if (!res.ok) throw new Error('Erro ao carregar palpites do grupo')
    return res.json().then((body: unknown) => {
      if (!isRecord(body) || !Array.isArray(body.members) || !Array.isArray(body.predictions))
        throw new Error(UNEXPECTED_RESPONSE)
      return body as T
    })
  })
}

export function groupPredictionsQueryOptions<T>(groupId: string, round?: string) {
  return queryOptions({
    queryKey: groupPredictionsQueryKey(groupId, round),
    staleTime: GROUP_PREDICTIONS_STALE_TIME_MS,
    queryFn: ({ signal }) => fetchGroupPredictions<T>(groupId, round, signal),
  })
}

export async function invalidateGroupPredictions(queryClient: QueryClient) {
  const filters = { queryKey: groupPredictionsQueryPrefix }
  await queryClient.cancelQueries(filters)
  return queryClient.invalidateQueries(filters)
}
