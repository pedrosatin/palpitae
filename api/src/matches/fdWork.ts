import { createProviderHttpObserver } from '../observability/providerHttp'
import { CallBudgetExhaustedError } from './callBudget'
import { isEspnRefusal } from './espnAccess'
import type { ProviderDrain } from './drainCoordinator'
import { CYCLE_FIXED_CALLS, type DrainBudget, type ItemBudget } from './drainBudget'
import { FootballDataQuotaError } from './footballDataQuota'
import {
  advanceCompetitionStatus,
  finalizeDrainRun,
  httpContextOf,
  scoreWithinBudget,
} from './postSync'
import { FootballDataSlotBusyError } from './providerBudget'
import { MIN_SCORING_CALLS } from './scoring'
import { syncFixtures, syncWriteCalls, type SyncOptions } from './sync'
import {
  drainProviderWork,
  WORK_BUSY_RETRY_MS,
  type DrainRun,
  type ProviderWorkItem,
  type SyncedHandler,
  type WorkOutcome,
} from './providerWork'

export {
  advanceCompetitionStatus,
  httpContextOf,
  logPostSyncFailures,
  scoreWithinBudget,
} from './postSync'

/**
 * Teto de `match_missing_from_feed` por execução, somando os itens (cada
 * competição tem o próprio teto em `MISSING_EVENTS_PER_COMPETITION`).
 */
export const MISSING_EVENTS_PER_DISCOVERY = 30

/**
 * Liga a fila durável de trabalho à sync da football-data (ADR-027): executa
 * itens reclamados com o orçamento compartilhado ligado, faz o pós-sync da
 * descoberta e do sync administrativo e expõe o dreno que o coordenador chama a
 * cada tick (`footballDataDrain`), que retoma o que ficou pendente por
 * orçamento, falha ou reinício, dentro da fatia de subrequests da invocação.
 */

/**
 * Rodada numérica vira `matchday`; fase de mata-mata ou rodada vazia buscam a
 * temporada inteira, como no poller.
 */
function matchdayOf(round: string): number | undefined {
  if (round === '') return undefined
  const matchday = Number.parseInt(round, 10)
  return Number.isNaN(matchday) ? undefined : matchday
}

/**
 * Custo estimado de um item da football-data, em chamadas (D1 e `fetch`), que o
 * dreno confere contra o saldo antes de começar o item. As estimativas são
 * conservadoras e são o piso: o maior custo real visto numa classe do dreno
 * (`DrainOptions.costClass`) só as sobe nos itens seguintes. `fdWork.test.ts`
 * mede cada classe e falha se o custo real passar da estimativa.
 *
 * - requisição: reserva de vaga + `fetch` (2); um 429 com retry soma 3 (gravar o
 *   bloqueio, reservar de novo e novo `fetch`) e fica fora: se o saldo não
 *   cobrir, o item volta à fila sem tentativa;
 * - gravação do calendário: `syncWriteCalls`. Rodada numérica, cerca de 10
 *   jogos entre 20 times (6); calendário da temporada, até 380 jogos (9);
 * - pontuação de todo item (resultado, varredura, manual e descoberta): o mínimo
 *   para planejar e gravar uma vez (`MIN_SCORING_CALLS`). A pontuação usa o que
 *   estiver livre no saldo; se não terminar, o item volta à fila sem tentativa e
 *   o próximo dreno retoma de onde parou;
 * - descoberta: mais a conferência de jogos ausentes (na gravação) e o avanço do
 *   status da competição (1).
 */
const REQUEST_CALLS = 2
const ROUND_MATCHES = 10
const SEASON_MATCHES = 380
const TEAMS = 20
export const RECONCILE_CALLS = 1

/**
 * Custo estimado só do sync do item (requisição e gravação de uma rodada ou do
 * calendário da temporada), sem o pós-sync. O poller admite a rodada por ele: a
 * pontuação do tick tem a reserva própria no fim (`SCORING_RESERVE_CALLS`).
 */
export function footballDataSyncCost(item: ProviderWorkItem): number {
  const season = matchdayOf(item.round) === undefined
  const matches = season ? SEASON_MATCHES : ROUND_MATCHES
  return REQUEST_CALLS + syncWriteCalls(matches, TEAMS, item.kind === 'discovery')
}

/** Custo estimado do item no dreno: o sync e o pós-sync (pontuação e, na descoberta, o status). */
export function footballDataItemCost(item: ProviderWorkItem): number {
  const sync = footballDataSyncCost(item) + MIN_SCORING_CALLS
  return item.kind === 'discovery' ? sync + RECONCILE_CALLS : sync
}

/** Itens com o mesmo tipo e o mesmo alcance (rodada ou temporada) custam o mesmo. */
function footballDataCostClass(item: ProviderWorkItem): string {
  return `${item.kind}:${matchdayOf(item.round) === undefined ? 'season' : 'round'}`
}

/** O item mais barato da football-data: um `result` de rodada numérica, com a pontuação. */
export function footballDataMinItemCalls(): number {
  return REQUEST_CALLS + syncWriteCalls(ROUND_MATCHES, TEAMS, false) + MIN_SCORING_CALLS
}

export type FdWorkDeps = {
  apiKey: string
  ae?: AnalyticsEngineDataset
  /**
   * Opções extras do sync por item; a descoberta passa o saldo compartilhado
   * de `match_missing_from_feed` da execução.
   */
  extraSyncOptions?: (item: ProviderWorkItem) => Partial<SyncOptions> | undefined
  now?: number
}

/**
 * Executa um item reclamado da fila: um syncFixtures com o orçamento
 * compartilhado ligado. Sem vaga (`FootballDataSlotBusyError`) ou com pausa de
 * cota vigente (`FootballDataQuotaError`), o item volta à fila sem contar
 * tentativa — o provedor não foi chamado. Falha de verdade (rede, 5xx, 429 sem
 * recuperação, falha de gravação) conta tentativa, até o teto da fila. Falta de
 * saldo de subrequests (`CallBudgetExhaustedError`) não é falha: propaga, e o
 * dreno devolve o item sem tentativa.
 */
export function runFootballDataWorkItem(
  deps: FdWorkDeps,
): (item: ProviderWorkItem, budget: ItemBudget) => Promise<WorkOutcome> {
  return async (item, budget) => {
    const observer = createProviderHttpObserver(deps.ae, {
      context: httpContextOf(item.kind),
      competitionId: item.competitionId,
    })
    const matchday = matchdayOf(item.round)
    try {
      const result = await syncFixtures({
        competitionCode: item.competitionCode,
        season: Number(item.season),
        ...(matchday !== undefined ? { matchday } : {}),
        apiKey: deps.apiKey,
        db: budget.db,
        coordinate: true,
        callGate: budget,
        onHttpAttempt: observer,
        ae: deps.ae,
        ...deps.extraSyncOptions?.(item),
      })
      return { item, status: 'done', result }
    } catch (err) {
      if (err instanceof CallBudgetExhaustedError) throw err
      if (err instanceof FootballDataSlotBusyError) {
        return {
          item,
          status: 'requeued',
          notBefore: (deps.now ?? Date.now()) + WORK_BUSY_RETRY_MS,
          error: err.message,
          providerBlocked: true,
        }
      }
      if (err instanceof FootballDataQuotaError) {
        return {
          item,
          status: 'requeued',
          notBefore: err.retryAt,
          error: err.message,
          providerBlocked: true,
        }
      }
      if (isEspnRefusal(err)) {
        return { item, status: 'requeued', notBefore: err.retryAt, error: err.message }
      }
      return {
        item,
        status: 'retry',
        error: err instanceof Error ? err.message : String(err),
      }
    }
  }
}

/**
 * Pós-sync: todo item pontua os jogos que o sync deixou encerrados sem
 * `scored_at`, e a descoberta ainda avança o status da competição. A rodada que
 * o poller adiou por saldo (`result`, `late`) ganha placar, pontos e ranking no
 * mesmo dreno, sem esperar o próximo tick do poller (ADR-027, adendo do ticket
 * 09). Falha ao pontuar vira erro do sync no resultado do item, e o poller
 * repontua pelo D1 (`PENDING_SCORING_SQL`); falha ao avançar o status fica no
 * evento próprio e só marca a execução com erro. Nada disso repete o sync: o
 * item termina, e o reprocesso é idempotente (upsert sem mudança não grava;
 * `scored_at` não volta; os pontos e o ranking são regravados, não somados).
 *
 * A pontuação gasta só o que está livre no saldo (e, na descoberta, deixa 1
 * para o avanço do status). Se não termina, o jogo que falta segue sem
 * `scored_at` e o item volta à fila sem tentativa nova (`incomplete`): o próximo
 * dreno repete o sync, barato e idempotente, e retoma a pontuação de onde parou.
 */
export function footballDataSyncedHandler(deps: {
  ae?: AnalyticsEngineDataset
  now?: number
}): SyncedHandler {
  return async (item, result, budget) => {
    const competitionId = result?.competitionId || item.competitionId
    if (competitionId) {
      const scoring = await scoreWithinBudget(
        competitionId,
        budget,
        item.kind === 'discovery' ? RECONCILE_CALLS : 0,
      )
      if (scoring) return scoring
    }
    if (item.kind === 'discovery') {
      const advanced = await advanceCompetitionStatus(
        budget.db,
        deps.ae,
        competitionId,
        deps.now ?? Date.now(),
        result?.discardedTbd ?? 0,
      )
      if (!advanced) return { kind: 'error', message: 'status não avançou', silent: true }
    }
  }
}

/**
 * Dreno da football-data para o coordenador (`runProviderDrains`): retoma o
 * trabalho pendente entre os ticks, na ordem de prioridade (resultado,
 * varredura e manual, depois descoberta), dentro da fatia de subrequests que o
 * coordenador entrega. Cada passada registra `provider_work_run`.
 */
export function footballDataDrain(deps: {
  apiKey: string
  ae?: AnalyticsEngineDataset
  now?: number
}): ProviderDrain {
  return {
    provider: 'football-data',
    minCalls: CYCLE_FIXED_CALLS + footballDataMinItemCalls(),
    queue: {},
    run: (budget) => drainFootballDataWork(budget, deps),
  }
}

async function drainFootballDataWork(
  budget: DrainBudget,
  deps: { apiKey: string; ae?: AnalyticsEngineDataset; now?: number },
): Promise<DrainRun> {
  const { ae } = deps
  const now = deps.now ?? Date.now()
  const startedAt = Date.now()
  const missingEvents = { remaining: MISSING_EVENTS_PER_DISCOVERY }
  const run = await drainProviderWork(budget, {
    provider: 'football-data',
    now,
    runItem: runFootballDataWorkItem({
      apiKey: deps.apiKey,
      ae,
      now,
      extraSyncOptions: (item) => (item.kind === 'discovery' ? { missingEvents } : undefined),
    }),
    onSynced: footballDataSyncedHandler({ ae, now }),
    itemCost: footballDataItemCost,
    costClass: footballDataCostClass,
    minItemCost: footballDataMinItemCalls(),
  })
  return finalizeDrainRun({ ae, provider: 'football-data', startedAt, budget, run })
}
