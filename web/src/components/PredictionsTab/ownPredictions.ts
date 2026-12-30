import { queryOptions, type QueryClient } from '@tanstack/react-query'
import { buildApiUrl } from '../../config'
import { apiFetch } from '../../lib/api'
import { groupPredictionsQueryKey } from '../../lib/groupPredictions'
import type { PredictionMap } from '../../lib/predictionOptimistic'
import { isListOf, isRecord, UNEXPECTED_RESPONSE } from '../../lib/responseShape'
import type { Prediction } from '../MatchCard/types'

export type ImportSources = Record<string, string[]> | null
type PredictionsResponse = {
  predictions: Prediction[]
  import_completed?: boolean
  import_sources?: Record<string, string[]>
}

export async function fetchOwnPredictions(groupId: string): Promise<{
  predictions: PredictionMap
  importCompleted: boolean
  importSources: ImportSources
}> {
  const res = await apiFetch(
    buildApiUrl('/predictions', new URLSearchParams({ group_id: groupId })),
  )
  if (!res.ok) throw new Error('Erro ao carregar palpites')
  const data: unknown = await res.json()
  if (!isRecord(data) || !isListOf(data.predictions, { match_id: 'string' }))
    throw new Error(UNEXPECTED_RESPONSE)
  const { predictions: list, import_completed, import_sources } = data as PredictionsResponse
  const predictions: PredictionMap = new Map()
  for (const p of list) predictions.set(p.match_id, p)
  return {
    predictions,
    importCompleted: import_completed === true,
    importSources: isRecord(import_sources) ? import_sources : null,
  }
}

const OWN_PREDICTIONS_STALE_TIME_MS = 30_000

export function ownPredictionsQueryOptions(groupId: string, userId: string | undefined) {
  return queryOptions({
    queryKey: [...groupPredictionsQueryKey(groupId), 'own', userId ?? ''] as const,
    staleTime: OWN_PREDICTIONS_STALE_TIME_MS,
    queryFn: () => fetchOwnPredictions(groupId),
  })
}

const PREFETCH_TTL_MS = 10_000

type OwnPredictions = ReturnType<typeof fetchOwnPredictions>

/** Por cliente e por conta, para um pedido nunca chegar a outra sessão. Cada um é usado uma vez. */
const prefetched = new WeakMap<QueryClient, Map<string, { data: OwnPredictions; at: number }>>()

export function prefetchOwnPredictions(queryClient: QueryClient, userId: string, groupId: string) {
  const byKey = prefetched.get(queryClient) ?? new Map<string, { data: OwnPredictions; at: number }>()
  prefetched.set(queryClient, byKey)
  const data = fetchOwnPredictions(groupId)
  data.catch(() => byKey.delete(`${userId}:${groupId}`))
  byKey.set(`${userId}:${groupId}`, { data, at: Date.now() })
}

export function takeOwnPredictions(
  queryClient: QueryClient,
  userId: string | undefined,
  groupId: string,
): OwnPredictions {
  const byKey = prefetched.get(queryClient)
  const hit = byKey?.get(`${userId}:${groupId}`)
  byKey?.delete(`${userId}:${groupId}`)
  return hit && Date.now() - hit.at < PREFETCH_TTL_MS ? hit.data : fetchOwnPredictions(groupId)
}
