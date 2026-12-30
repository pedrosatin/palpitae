import { useQuery, useQueryClient, type QueryKey, type UseQueryResult } from '@tanstack/react-query'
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

function simulationPicks(
  ownQuery: UseQueryResult<{ predictions: PredictionMap }>,
  groupQuery: UseQueryResult<GroupPicksResponse>,
  ownIsCurrent: boolean,
  groupIsCurrent: boolean,
  userId: string | undefined,
) {
  const groupData = groupQuery.data?.self_user_id === userId ? groupQuery.data : undefined
  const useOwnPicks =
    ownQuery.data !== undefined &&
    (groupData === undefined || ownQuery.dataUpdatedAt >= groupQuery.dataUpdatedAt) &&
    ownIsCurrent
  const isPending =
    !useOwnPicks &&
    !groupIsCurrent &&
    (ownQuery.isFetching || groupQuery.isFetching)
  const isError =
    !isPending && !groupQuery.isFetching && (groupQuery.isError || groupData === undefined)
  return {
    picks: useOwnPicks ? ownPicks(ownQuery.data.predictions) : selfPicks(groupData),
    groupPredictions: groupQuery.isError ? undefined : groupData?.predictions,
    groupRefreshing: groupQuery.isFetching,
    hasOwnData: useOwnPicks,
    isPending,
    isError,
    errorMessage: isError ? 'Não deu para carregar os palpites do grupo.' : null,
    refetch: () => {
      if (!useOwnPicks) void ownQuery.refetch()
      void groupQuery.refetch()
    },
  }
}

export function useStandingsPicks(
  activeMode: TableMode,
  groupId: string | undefined,
  userId: string | undefined,
) {
  const queryClient = useQueryClient()
  const isCurrent = (queryKey: QueryKey) => {
    const state = queryClient.getQueryState(queryKey)
    return state?.data !== undefined && !state.isInvalidated
  }
  const ownOptions = ownPredictionsQueryOptions(groupId ?? '', userId)
  const groupOptions = groupPredictionsQueryOptions<GroupPicksResponse>(groupId ?? '')
  const groupIsCurrent =
    isCurrent(groupOptions.queryKey) &&
    queryClient.getQueryData(groupOptions.queryKey)?.self_user_id === userId
  const simulating = activeMode === 'simular' && groupId !== undefined
  const ownQuery = useQuery({
    ...ownOptions,
    enabled:
      (activeMode === 'meus_palpites' && groupId !== undefined) ||
      (simulating && !groupIsCurrent),
  })
  const groupQuery = useQuery({ ...groupOptions, enabled: simulating })

  if (activeMode === 'meus_palpites') {
    return {
      picks: ownPicks(ownQuery.data?.predictions),
      groupPredictions: undefined,
      groupRefreshing: false,
      hasOwnData: ownQuery.data !== undefined,
      isPending: ownQuery.isPending,
      isError: ownQuery.isError,
      errorMessage: ownQuery.isError ? 'Não deu para carregar seus palpites.' : null,
      refetch: () => void ownQuery.refetch(),
    }
  }

  if (activeMode === 'simular') {
    return simulationPicks(
      ownQuery,
      groupQuery,
      isCurrent(ownOptions.queryKey),
      groupIsCurrent,
      userId,
    )
  }

  return {
    picks: new Map<string, PickScore>(),
    groupPredictions: undefined,
    groupRefreshing: false,
    hasOwnData: false,
    isPending: false,
    isError: false,
    errorMessage: null,
    refetch: () => {},
  }
}
