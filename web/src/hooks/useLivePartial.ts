import { useCallback, useSyncExternalStore } from 'react'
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

const LIVE_PARTIAL_TTL_MS = 15 * 60_000
const MAX_TIMEOUT_MS = 2 ** 31 - 1

function partialExpiresAt(partial: LivePartial): number | null {
  if (partial.status !== 'live') return null
  const updatedAt = Date.parse(partial.updated_at)
  const nextStart = Date.parse(partial.next_start ?? '')
  const latest = Math.max(
    Number.isFinite(updatedAt) ? updatedAt : -Infinity,
    Number.isFinite(nextStart) ? nextStart : -Infinity,
  )
  return Number.isFinite(latest) ? latest + LIVE_PARTIAL_TTL_MS : null
}

function subscribeToExpiry(expiresAt: number | null, onStoreChange: () => void) {
  if (expiresAt === null) return () => {}
  let id: ReturnType<typeof setTimeout> | undefined
  const schedule = () => {
    const delay = expiresAt - Date.now()
    if (delay <= 0) return
    id = setTimeout(() => {
      if (expiresAt - Date.now() > 0) {
        schedule()
        return
      }
      onStoreChange()
    }, Math.min(delay, MAX_TIMEOUT_MS))
  }
  schedule()
  return () => {
    if (id !== undefined) clearTimeout(id)
  }
}

export function useCurrentPartial(groupId: string) {
  const { partial, loading } = useLivePartial(groupId)
  const expiresAt = partialExpiresAt(partial)
  const subscribe = useCallback(
    (onStoreChange: () => void) => subscribeToExpiry(expiresAt, onStoreChange),
    [expiresAt],
  )
  const getSnapshot = useCallback(
    () => expiresAt !== null && expiresAt > Date.now(),
    [expiresAt],
  )
  const live = useSyncExternalStore(subscribe, getSnapshot, () => false)

  return { partial: live ? partial : NONE, loading }
}
