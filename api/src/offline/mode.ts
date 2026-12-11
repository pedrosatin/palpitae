import type { Env } from '../types'

/**
 * Hosts que o modo offline ainda alcança: só o login com Google. O resto
 * (football-data, ESPN, Resend, Mailjet, Wikipedia, API da Cloudflare) é recusado.
 */
export const OFFLINE_ALLOWED_HOSTS: ReadonlySet<string> = new Set([
  'accounts.google.com',
  'oauth2.googleapis.com',
  'www.googleapis.com',
  'openidconnect.googleapis.com',
])

export class ExternalCallBlockedError extends Error {
  constructor(readonly host: string) {
    super(`Chamada externa bloqueada no modo offline: ${host}`)
    this.name = 'ExternalCallBlockedError'
  }
}

export function isOfflineMode(env: Pick<Env, 'OFFLINE_MODE'> | undefined): boolean {
  return env?.OFFLINE_MODE === '1'
}

function requestHost(input: RequestInfo | URL): string {
  if (input instanceof Request) return new URL(input.url).hostname
  return new URL(String(input)).hostname
}

/** `fetch` que só passa para os hosts permitidos e recusa os demais sem sair do Worker. */
export function offlineFetch(original: typeof fetch): typeof fetch {
  return (input, init) => {
    const host = requestHost(input)
    if (!OFFLINE_ALLOWED_HOSTS.has(host)) {
      console.warn(`[offline] Chamada externa bloqueada: ${host}`)
      return Promise.reject(new ExternalCallBlockedError(host))
    }
    return original(input, init)
  }
}

let guardInstalled = false

/**
 * Rede de segurança do modo offline. Os crons já pulam os provedores, mas uma
 * rota de admin (sync manual, radar) ou um e-mail disparado por rota HTTP
 * chamaria o `fetch` global. Trocá-lo no isolate cobre todos esses caminhos
 * de uma vez, sem espalhar a checagem por cada cliente.
 */
export function installOutboundGuard(env: Pick<Env, 'OFFLINE_MODE'> | undefined): void {
  if (guardInstalled || !isOfflineMode(env)) return
  globalThis.fetch = offlineFetch(globalThis.fetch.bind(globalThis))
  guardInstalled = true
}
