import { useNow } from './useNow'
import { useQuery } from '@tanstack/react-query'
import { buildApiUrl } from '../config'
import { apiFetch } from '../lib/api'

interface LivePartialStanding {
  user_id: string
  position: number
  round_points: number
  round_exact: number
  season_position?: number
  season_points?: number
  season_exact?: number
}

export type LivePartial =
  | {
      status: 'live'
      round: string
      updated_at: string
      next_start?: string
      standings: LivePartialStanding[]
    }
  | { status: 'none'; stale?: true }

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
    if (body?.status === 'none' && body.stale === true) return body
    if (!body || body.status !== 'live') return NONE
    if (typeof body.round !== 'string' || !Array.isArray(body.standings)) return NONE
    return body
  })
}

export function useLivePartial(groupId: string) {
  const query = useQuery({
    queryKey: livePartialQueryKey(groupId),
    queryFn: ({ signal }) => fetchLivePartial(groupId, signal),
    retry: false,
    refetchInterval: (query) =>
      query.state.data?.status === 'live' || query.state.data?.stale ? LIVE_PARTIAL_POLL_MS : false,
  })

  const partial = query.isError || !query.data ? NONE : query.data
  return {
    partial,
    loading: query.isPending,
  }
}

export function useCurrentPartial(groupId: string) {
  const { partial, loading } = useLivePartial(groupId)
  const now = useNow(15_000)
  const cutoff = now - 15 * 60_000
  const live =
    partial.status === 'live' &&
    (Date.parse(partial.updated_at) > cutoff || Date.parse(partial.next_start ?? '') > cutoff)
  return { partial: live ? partial : NONE, loading }
}
