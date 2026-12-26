/**
 * Eventos de sucesso do funil de aquisição (GA4).
 *
 * Os `click_*` dizem que o usuário tentou; estes dizem que a ação terminou:
 * login concluído, convite compartilhado, entrada no grupo. Os nomes `login` e
 * `join_group` são eventos recomendados do GA4, então aparecem nos relatórios
 * padrão sem configuração extra. Ver docs/analytics.md.
 *
 * A conversão do caminho por pedido fica no evento de servidor `group_joined`
 * com `entry_method=request`. No navegador do dono, a aprovação dispara
 * `approve_join_request` (sem dado pessoal). Quem pede dispara `join_request`.
 */
import { trackEvent } from './ga'
import { getGuideOrigin } from './guideOrigin'

export type ShareInviteMethod = 'whatsapp' | 'twitter' | 'copy_link' | 'copy_code' | 'native'

export type ShareInviteContext =
  | 'create_group'
  | 'group_detail'
  | 'group_link'
  | 'exact_milestone'
  | 'unlikely_exact'
  | 'group_solo_banner'
  | 'first_prediction_solo'
  | 'predictions_save_solo'

/**
 * Convite compartilhado. `context` é o mesmo prefixo dos cliques
 * (`create_group`, `group_detail`, `group_link`, `exact_milestone`,
 * `unlikely_exact`, `group_solo_banner`, `first_prediction_solo`,
 * `predictions_save_solo`).
 */
export function trackShareInvite(method: ShareInviteMethod, context: ShareInviteContext): void {
  trackEvent('share_invite', { method, context })
}

/** Métodos que o cliente envia em `join_group` / `POST /groups/join`. Sem `request`. */
export type JoinGroupEntryMethod = 'convite_link' | 'convite_antigo' | 'codigo'

/** Entrada no grupo confirmada pela API (caminho por convite/código). */
export function trackJoinGroup(entryMethod: JoinGroupEntryMethod): void {
  trackEvent('join_group', { entry_method: entryMethod })
}

/** Pedido de entrada enviado pelo link público do grupo. */
export function trackJoinRequest(): void {
  trackEvent('join_request')
}

/**
 * Dono aprovou um pedido na aba Membros. Sem dado pessoal; a conversão do
 * caminho por pedido é o `group_joined` do servidor com `entry_method=request`.
 */
export function trackApproveJoinRequest(): void {
  trackEvent('approve_join_request')
}

const LOGIN_PENDING_KEY = 'palpitae:login-pendente'

export type LoginMethod = 'google' | 'google_onetap' | 'passkey'

export function hasPendingLogin(): boolean {
  try {
    return sessionStorage.getItem(LOGIN_PENDING_KEY) !== null
  } catch {
    return true
  }
}

export function markLoginStarted(method: LoginMethod = 'google'): void {
  try {
    sessionStorage.setItem(LOGIN_PENDING_KEY, method)
  } catch {
    // Sem sessionStorage, o login segue normal e o evento `login` não é enviado.
  }
}

/**
 * Consome a tentativa quando a sessão resolve, para uma falha não ser contada
 * depois como login. Retorna o método quando a sessão confirmou a tentativa.
 */
export function trackLoginIfPending(authenticated: boolean): LoginMethod | null {
  let method: string | null = null
  try {
    method = sessionStorage.getItem(LOGIN_PENDING_KEY)
    sessionStorage.removeItem(LOGIN_PENDING_KEY)
  } catch {
    return null
  }
  if (authenticated && method) {
    const origem = getGuideOrigin()
    trackEvent('login', { method, ...(origem ? { origem } : {}) })
    return method as LoginMethod
  }
  return null
}
