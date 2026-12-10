import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback } from 'react'
import { fetchSeasonInvites, type SeasonInvite } from '../../../lib/seasonInvites'

export const seasonInvitesQueryKey = ['season-invites'] as const

const SEASON_INVITES_STALE_TIME_MS = 30_000

export function useSeasonInvites() {
  const queryClient = useQueryClient()
  const query = useQuery({
    queryKey: seasonInvitesQueryKey,
    queryFn: () => fetchSeasonInvites(),
    staleTime: SEASON_INVITES_STALE_TIME_MS,
    retry: false,
    retryOnMount: false,
  })

  const removeInvite = useCallback(
    (inviteId: string) => {
      queryClient.setQueryData<SeasonInvite[]>(seasonInvitesQueryKey, (previous) =>
        previous?.filter((row) => row.id !== inviteId),
      )
    },
    [queryClient],
  )

  return {
    invites: query.data ?? null,
    settled: query.isFetched,
    loadError: query.error,
    removeInvite,
  }
}
