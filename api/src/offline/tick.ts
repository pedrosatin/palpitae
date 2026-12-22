import { refreshLiveRoundSnapshots, type LiveSnapshotOutcome } from '../groups/liveRoundSnapshots'
import { countD1Calls, type CallBudget } from '../matches/callBudget'
import { competitionsToScore, POLLER_CALL_BUDGET, scoreCompetitions } from '../matches/poller'
import { logError } from '../observability/events'

export interface OfflineTickResult {
  competitions: number
  matchesScored: number
  unfinished: number
  snapshot: LiveSnapshotOutcome | null
  failures: number
}

/**
 * O que o cron do poller faz depois de sincronizar, sem sincronizar: pontua os
 * jogos encerrados ainda sem pontos (o que atualiza o ranking materializado) e
 * refaz o snapshot da parcial ao vivo. Os placares vêm do D1, escritos à mão
 * na homologação.
 */
export async function runOfflineTick(
  rawDb: D1Database,
  ae: AnalyticsEngineDataset | undefined,
  now = Date.now(),
): Promise<OfflineTickResult> {
  const budget: CallBudget = { limit: POLLER_CALL_BUDGET, used: 0 }
  const db = countD1Calls(rawDb, budget)
  const toScore = await competitionsToScore(db, new Set())
  const scoring = await scoreCompetitions(db, ae, budget, toScore)

  let snapshot: LiveSnapshotOutcome | null = null
  try {
    snapshot = await refreshLiveRoundSnapshots(db, new Date(now).toISOString(), budget)
  } catch (err) {
    logError(ae, 'live_round_snapshot_error', '[offline] Snapshot da parcial falhou:', err, {
      blobs: [''],
    })
  }

  const result = {
    competitions: toScore.length,
    matchesScored: scoring.matchesScored,
    unfinished: scoring.unfinished,
    snapshot,
    failures: scoring.failures.length,
  }
  console.info('[offline] Tick sem provedores:', JSON.stringify(result))
  return result
}
