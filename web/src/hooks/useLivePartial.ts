import { useQuery } from '@tanstack/react-query'
import { buildApiUrl } from '../config'
import { apiFetch } from '../lib/api'

export interface LivePartialStanding {
  user_id: string
  position: number
  round_points: number
  round_exact: number
}

export type LivePartial =
  | { status: 'live'; round: string; updated_at: string; standings: LivePartialStanding[] }
  | { status: 'none' }

const NONE: LivePartial = { status: 'none' }

export const LIVE_PARTIAL_POLL_MS = 60_000

export function livePartialQueryKey(groupId: string) {
  return ['groups', 'live-partial', groupId] as const
}

function fetchLivePartial(groupId: string, signal?: AbortSignal): Promise<LivePartial> {
  return apiFetch(buildApiUrl(`/groups/${encodeURIComponent(groupId)}/live-partial`), {
    signal,
  }).then(async (response) => {
    if (!response.ok) throw new Error('Erro ao carregar a parcial')
    const body = (await response.json()) as LivePartial
    if (!body || body.status !== 'live') return NONE
    if (typeof body.round !== 'string' || !Array.isArray(body.standings)) return NONE
    return body
  })
}

export function useLivePartial(groupId: string, enabled = true) {
  const query = useQuery({
    queryKey: livePartialQueryKey(groupId),
    queryFn: ({ signal }) => fetchLivePartial(groupId, signal),
    enabled,
    retry: false,
    refetchInterval: (query) =>
      query.state.data?.status === 'live' ? LIVE_PARTIAL_POLL_MS : false,
  })

  if (!enabled) {
    return { partial: NONE, loading: false }
  }

  const partial = query.isError || !query.data ? NONE : query.data
  return {
    partial,
    loading: query.isPending,
  }
}
