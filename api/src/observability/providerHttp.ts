import { logEvent } from './events'

type ProviderName = 'espn' | 'football-data'

/** Quem disparou a tentativa. */
export type ProviderHttpContext = 'poller' | 'discovery' | 'fallback' | 'sync'

export type ProviderHttpAttempt = {
  provider: ProviderName
  status: number
  durationMs: number
  quotaRemaining?: number | null
  quotaResetSeconds?: number | null
}

/** Chamado pelo cliente do provedor depois de cada tentativa. Nunca lança. */
export type ProviderHttpObserver = (attempt: ProviderHttpAttempt) => void

/** Fração dos sucessos (2xx/3xx) que vira evento. */
export const HTTP_SUCCESS_SAMPLE_RATE = 0.1

/** Falha = sem resposta (0) ou 4xx/5xx. */
export function isHttpFailure(status: number): boolean {
  return status === 0 || status >= 400
}

export type ProviderHttpScope = {
  context: ProviderHttpContext
  competitionId?: string
}

/**
 * Observer que escreve no Analytics Engine. Sem binding devolve `undefined`:
 * os clientes não medem nada em dev local, no radar (GitHub Actions) e nos
 * testes que não passam `ae`. `random` existe para os testes fixarem a amostra.
 */
export function createProviderHttpObserver(
  ae: AnalyticsEngineDataset | undefined,
  scope: ProviderHttpScope,
  random: () => number = Math.random,
): ProviderHttpObserver | undefined {
  if (!ae) return undefined

  return ({ provider, status, durationMs, quotaRemaining, quotaResetSeconds }) => {
    const exact = isHttpFailure(status) || quotaRemaining === 0
    if (!exact && random() >= HTTP_SUCCESS_SAMPLE_RATE) return

    const doubles = [Math.max(0, Math.round(durationMs)), exact ? 1 : 1 / HTTP_SUCCESS_SAMPLE_RATE]
    if (quotaRemaining !== undefined || quotaResetSeconds !== undefined) {
      doubles.push(quotaRemaining ?? -1, quotaResetSeconds ?? -1)
    }

    try {
      logEvent(ae, 'provider_http_attempt', {
        blobs: [provider, scope.competitionId ?? '', String(status), scope.context],
        doubles,
      })
    } catch {
    }
  }
}

/** Avisa o observer sem deixar um erro dele escapar para o cliente do provedor. */
export function notifyHttpAttempt(
  observer: ProviderHttpObserver | undefined,
  attempt: ProviderHttpAttempt,
): void {
  if (!observer) return
  try {
    observer(attempt)
  } catch {
  }
}
