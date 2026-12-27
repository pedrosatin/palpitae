import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef } from 'react'
import { prefetchOwnPredictions } from '../../components/PredictionsTab/ownPredictions'
import { useMediaQuery } from '../../hooks/useMediaQuery'
import { competitionMatchesQueryOptions } from '../../lib/competitionMatches'
import { groupMembersQueryOptions } from '../../lib/groupMembers'
import { groupsListQueryOptions } from '../../lib/groupsList'
import { groupDetailQueryKey } from './hooks'
import type { Tab } from './types'

const RANKING_COLUMN_QUERY = '(min-width: 70em)'

function usePrefetchTabData(
  groupId: string,
  userId: string,
  tab: Tab,
  rankingColumn: boolean,
) {
  const queryClient = useQueryClient()
  const latest = useRef({ userId, tab, rankingColumn })

  useEffect(() => {
    latest.current = { userId, tab, rankingColumn }
  })

  useEffect(() => {
    const { userId, tab, rankingColumn } = latest.current
    if (tab === 'predictions') {
      if (!queryClient.getQueryData(groupDetailQueryKey(groupId)))
        prefetchOwnPredictions(queryClient, userId, groupId)
      void queryClient.prefetchQuery(groupsListQueryOptions(userId))
      const listed = queryClient
        .getQueryData(groupsListQueryOptions(userId).queryKey)
        ?.groups.find((group) => group.id === groupId)
      if (listed) {
        void queryClient.prefetchQuery(competitionMatchesQueryOptions(listed.competition_id))
      }
    }
    if (rankingColumn || tab === 'leaderboard') {
      void queryClient.prefetchQuery(groupMembersQueryOptions(groupId))
    }
  }, [groupId, queryClient])
}

export function useVisibleTab(groupId: string, userId: string, requestedTab: Tab) {
  const rankingColumn = useMediaQuery(RANKING_COLUMN_QUERY)
  const activeTab = rankingColumn && requestedTab === 'leaderboard' ? 'predictions' : requestedTab
  usePrefetchTabData(groupId, userId, activeTab, rankingColumn)
  return { rankingColumn, activeTab }
}
