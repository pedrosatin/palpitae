import { useQuery } from '@tanstack/react-query'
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

export function useStandingsPicks(
  activeMode: TableMode,
  groupId: string | undefined,
  userId: string | undefined,
) {
  const ownQuery = useQuery({
    ...ownPredictionsQueryOptions(groupId ?? '', userId),
    enabled: activeMode === 'meus_palpites' && groupId !== undefined,
  })
  const groupQuery = useQuery({
    ...groupPredictionsQueryOptions<GroupPicksResponse>(groupId ?? ''),
    enabled: activeMode === 'simular' && groupId !== undefined,
  })

  if (activeMode === 'meus_palpites') {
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

  if (activeMode === 'simular') {
    return {
      picks: groupQuery.data ? selfPicks(groupQuery.data) : ownPicks(ownQuery.data?.predictions),
      groupPredictions: groupQuery.data?.predictions,
      hasOwnData: ownQuery.data !== undefined,
      isPending: groupQuery.isPending,
      isError: groupQuery.isError,
      errorMessage: groupQuery.isError ? 'Não deu para carregar os palpites do grupo.' : null,
      refetch: () => void groupQuery.refetch(),
    }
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
