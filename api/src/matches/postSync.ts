import type { D1Database } from '@cloudflare/workers-types'
import { logError, tryLogError, tryLogEvent } from '../observability/events'
import type { ProviderHttpContext } from '../observability/providerHttp'
import { CallBudgetExhaustedError } from './callBudget'
import { reconcileCompetitionStatus, type DiscoveryQueueGuard } from './competitionLifecycle'
import type { DrainBudget, ItemBudget } from './drainBudget'
import {
  type DrainRun,
  type ProviderWorkKind,
  type SyncedOutcome,
} from './providerWork'
import { scoreUnprocessedMatches } from './scoring'

/** Quem disparou a tentativa, na telemetria por item. */
export function httpContextOf(kind: ProviderWorkKind): ProviderHttpContext {
  return kind === 'discovery' ? 'discovery' : kind === 'manual' ? 'sync' : 'poller'
}

/**
 * Avança o status da competição depois de um sync bem-sucedido da descoberta.
 * Falha do D1 aqui vira `competition_status_error`, separada dos erros de
 * provedor; o status fica como estava e a próxima descoberta tenta de novo.
 * Falta de saldo de subrequests (`CallBudgetExhaustedError`) não vira evento:
 * sobe, e o dreno devolve o item sem tentativa para retomar.
 */
export async function advanceCompetitionStatus(
  db: D1Database,
  ae: AnalyticsEngineDataset | undefined,
  competitionId: string,
  now: number,
  tbdDiscarded: number,
  queue?: DiscoveryQueueGuard,
): Promise<boolean> {
  try {
    const status = await reconcileCompetitionStatus(db, competitionId, now, tbdDiscarded, queue)
    if (status === 'finished') {
      console.info(`[discovery] Competição ${competitionId} encerrada; sai da descoberta diária.`)
    }
    return true
  } catch (err) {
    if (err instanceof CallBudgetExhaustedError) throw err
    logError(
      ae,
      'competition_status_error',
      `[discovery] Status da competição não avançou comp=${competitionId}:`,
      err,
      { blobs: [competitionId] },
    )
    return false
  }
}

/**
 * Pontua a competição com o saldo do item, menos `reserved` chamadas que o
 * pós-sync ainda vai gastar. Devolve o que o pós-sync deve registrar quando a
 * pontuação não terminou ou falhou, e `undefined` quando terminou.
 */
export async function scoreWithinBudget(
  competitionId: string,
  budget: ItemBudget,
  reserved = 0,
): Promise<SyncedOutcome | undefined> {
  try {
    const outcome = await scoreUnprocessedMatches(
      competitionId,
      budget.db,
      Math.max(0, budget.callsLeft() - reserved),
    )
    return outcome.complete ? undefined : { kind: 'incomplete' }
  } catch (err) {
    if (err instanceof CallBudgetExhaustedError) return { kind: 'incomplete' }
    return { kind: 'error', message: err instanceof Error ? err.message : String(err) }
  }
}

/**
 * Registra o pós-sync que falhou. Falha do pós-sync não repete o item, mas não
 * pode sumir. `provider` entra na mensagem (o dreno da ESPN o informa).
 */
export function logPostSyncFailures(
  ae: AnalyticsEngineDataset | undefined,
  run: DrainRun,
  provider = '',
): number {
  let count = 0
  for (const outcome of run.outcomes) {
    if (outcome.status !== 'done') continue
    if (outcome.post?.kind === 'silent_error') {
      count += 1
      continue
    }
    if (outcome.post?.kind !== 'error') continue
    count += 1
    tryLogError(
      ae,
      'football_api_error',
      `[drain] Pós-sync${provider ? ` da ${provider}` : ''} falhou item=${outcome.item.kind}/${outcome.item.competitionCode}:`,
      outcome.post.message,
      { blobs: ['drain_post_sync'] },
    )
  }
  return count
}

/** Fecha o dreno: telemetria de pós-sync + `provider_work_run`. */
export function finalizeDrainRun(opts: {
  ae?: AnalyticsEngineDataset
  provider: string
  postLabel?: string
  startedAt: number
  budget: DrainBudget
  run: DrainRun
}): DrainRun {
  const { ae, provider, postLabel = '', startedAt, budget, run } = opts
  const postFailures = logPostSyncFailures(ae, run, postLabel)
  const failed = run.failed > 0 || postFailures > 0 || run.settleError !== undefined
  tryLogEvent(ae, 'provider_work_run', {
    blobs: [failed ? 'error' : 'ok', provider],
    doubles: [
      run.claimed,
      run.done,
      run.requeued,
      run.failed,
      Date.now() - startedAt,
      run.released,
      budget.used,
    ],
  })
  return run
}
