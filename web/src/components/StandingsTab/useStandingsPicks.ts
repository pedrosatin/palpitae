import { useQuery, useQueryClient } from '@tanstack/react-query'
import { groupPredictionsQueryOptions } from '../../lib/groupPredictions'
import type { PredictionMap } from '../../lib/predictionOptimistic'
import type { PickScore } from '../../lib/standingsSimulation'
import type { GroupPicksResponse } from '../GroupPicksTab/useGroupPicksTab'
import { ownPredictionsQueryOptions } from '../PredictionsTab/ownPredictions'
import type { TableMode } from './SimulationToggle'

function selfPicks(data: GroupPicksResponse | undefined): Map<string, PickScore> {
  const picks = new Map<string, PickScore>()
  if (!data || !data.self_user_id) return picks
  for (const p of data.predictions) {
    if (p.user_id !== data.self_user_id) continue
    picks.set(p.match_id, { home: p.predicted_home_score, away: p.predicted_away_score })
  }
  return picks
}

function ownPicks(predictions: PredictionMap | undefined): Map<string, PickScore> {
  const picks = new Map<string, PickScore>()
  if (!predictions) return picks
  for (const [matchId, p] of predictions) {
    picks.set(matchId, { home: p.predicted_home_score, away: p.predicted_away_score })
  }
  return picks
}

type CacheFreshness = {
  data: GroupPicksResponse | undefined
  isError: boolean
  isInvalidated: boolean
  dataUpdatedAt: number
  staleTime: number
}

type OwnCacheState = {
  hasData: boolean
  isInvalidated: boolean
  dataUpdatedAt: number
}

function isFreshByTime(dataUpdatedAt: number, staleTime: number): boolean {
  return dataUpdatedAt > 0 && Date.now() - dataUpdatedAt < staleTime
}

function canReuseFreshGroupCache(
  activeMode: TableMode,
  groupId: string | undefined,
  userId: string | undefined,
  group: CacheFreshness,
  own: OwnCacheState,
): boolean {
  if (activeMode !== 'meus_palpites' || !groupId || !userId) return false
  if (!group.data || group.data.self_user_id !== userId) return false
  if (group.isError || group.isInvalidated || !isFreshByTime(group.dataUpdatedAt, group.staleTime)) {
    return false
  }
  return !own.hasData || own.isInvalidated || group.dataUpdatedAt >= own.dataUpdatedAt
}

function myPicksResult(
  reuseGroupCache: boolean,
  groupData: GroupPicksResponse | undefined,
  ownQuery: {
    data: { predictions: PredictionMap } | undefined
    isPending: boolean
    isError: boolean
    refetch: () => Promise<unknown>
  },
) {
  if (reuseGroupCache) {
    return {
      picks: selfPicks(groupData),
      groupPredictions: undefined,
      hasOwnData: true,
      isPending: false,
      isError: false,
      errorMessage: null,
      refetch: () => void ownQuery.refetch(),
    }
  }
  return {
    picks: ownPicks(ownQuery.data?.predictions),
    groupPredictions: undefined,
    hasOwnData: ownQuery.data !== undefined,
    isPending: ownQuery.isPending,
    isError: ownQuery.isError,
    errorMessage: ownQuery.isError ? 'Não deu para carregar seus palpites.' : null,
    refetch: () => void ownQuery.refetch(),
  }
}

function draftPicksResult(
  ownQuery: { data: { predictions: PredictionMap } | undefined; dataUpdatedAt: number },
  ownInvalidated: boolean,
  groupQuery: {
    data: GroupPicksResponse | undefined
    dataUpdatedAt: number
    isPending: boolean
    isError: boolean
    refetch: () => Promise<unknown>
  },
) {
  const useOwnPicks =
    ownQuery.data !== undefined &&
    ownQuery.dataUpdatedAt >= groupQuery.dataUpdatedAt &&
    !ownInvalidated
  return {
    picks: useOwnPicks ? ownPicks(ownQuery.data?.predictions) : selfPicks(groupQuery.data),
    groupPredictions: groupQuery.isError ? undefined : groupQuery.data?.predictions,
    hasOwnData: useOwnPicks,
    isPending: groupQuery.isPending,
    isError: groupQuery.isError,
    errorMessage: groupQuery.isError ? 'Não deu para carregar os palpites do grupo.' : null,
    refetch: () => void groupQuery.refetch(),
  }
}

export function useStandingsPicks(
  activeMode: TableMode,
  groupId: string | undefined,
  userId: string | undefined,
) {
  const queryClient = useQueryClient()
  const ownOptions = ownPredictionsQueryOptions(groupId ?? '', userId)
  const groupOptions = groupPredictionsQueryOptions<GroupPicksResponse>(groupId ?? '')
  const groupQuery = useQuery({
    ...groupOptions,
    enabled: activeMode === 'simular' && groupId !== undefined,
  })
  const groupState = queryClient.getQueryState(groupOptions.queryKey)
  const ownState = queryClient.getQueryState(ownOptions.queryKey)
  const groupStaleTime = typeof groupOptions.staleTime === 'number' ? groupOptions.staleTime : 0
  const reuseGroupCache = canReuseFreshGroupCache(
    activeMode,
    groupId,
    userId,
    {
      data: groupQuery.data,
      isError: groupQuery.isError,
      isInvalidated: groupState?.isInvalidated ?? false,
      dataUpdatedAt: groupQuery.dataUpdatedAt,
      staleTime: groupStaleTime,
    },
    {
      hasData: ownState?.data !== undefined,
      isInvalidated: ownState?.isInvalidated ?? false,
      dataUpdatedAt: ownState?.dataUpdatedAt ?? 0,
    },
  )
  const ownQuery = useQuery({
    ...ownOptions,
    enabled: activeMode === 'meus_palpites' && groupId !== undefined && !reuseGroupCache,
  })

  if (activeMode === 'meus_palpites') {
    return myPicksResult(reuseGroupCache, groupQuery.data, ownQuery)
  }

  if (activeMode === 'simular') {
    return draftPicksResult(ownQuery, ownState?.isInvalidated ?? false, groupQuery)
  }

  return {
    picks: new Map<string, PickScore>(),
    groupPredictions: undefined,
    hasOwnData: false,
    isPending: false,
    isError: false,
    errorMessage: null,
    refetch: () => {},
  }
}
