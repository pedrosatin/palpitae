import type { Context } from 'hono'
import { createMiddleware } from 'hono/factory'
import { getCookie } from 'hono/cookie'
import type { AppContext } from '../types'
import { HMAC_SHA256, importHmacKey } from '../auth/crypto'
import { cookieName } from '../auth/cookies'
import { hexEncode } from '../auth/encoding'
import { resolveSession } from '../auth/middleware'
import { nonAdminUserId } from '../auth/permissions'
import { sessionHash } from '../auth/session'
import { logError } from '../observability/events'
import { meterD1Rows, type D1RowUsage } from './d1Usage'
import {
  consumeWithinBudget,
  DAY_SECONDS,
  dayStart,
  WINDOW_SECONDS,
  type DailyBudget,
  type DailyKeys,
  type DailyLimits,
} from './requestBuckets'

type AnonymousCategory = 'read' | 'write' | 'oauth'
type Category = AnonymousCategory | 'revocation'

const LIMITS: Record<Category, number> = {
  read: 300,
  write: 60,
  oauth: 30,
  revocation: 10,
}

export const SHARED_PROXY_LIMITS: Record<AnonymousCategory, number> = {
  read: 3000,
  write: 600,
  oauth: 300,
}

export const CLIENT_IP_HEADER = 'X-Palpitae-Client-IP'
export const PROXY_SECRET_HEADER = 'X-Palpitae-Proxy-Secret'
/** Só a Function de convite envia; o proxy público remove (web/functions/api/[[path]].ts). */
export const INVITE_OPEN_HEADER = 'X-Palpitae-Invite-Open'
/** Hash anônimo da correlação de 24 h; o proxy público também remove. */
export const INVITE_CORR_HEADER = 'X-Palpitae-Invite-Corr'
/** Marca abertura com sessão já presente; o proxy público também remove. */
export const INVITE_SESSION_HEADER = 'X-Palpitae-Invite-Session'

const WORKER_EGRESS_IP = '2a06:98c0:3600::103'

const IP_PATTERN = /^[0-9a-fA-F:.]{2,45}$/

const DAILY_D1_ROWS = { read: 250_000, written: 5_000 }
export const DAILY_READ_COST_PER_REQUEST = 200
const DAILY_ANON_WRITTEN = 2_000
const DAILY_ANON_SHARED_WRITTEN = 10_000
const DAILY_ANON_OAUTH_WRITTEN = 1_500
const DAILY_ANON_SHARED_OAUTH_WRITTEN = 7_500

// Linhas que a gravação do balde diário escreve para cada linha do balde, com a linha
// e a entrada dela no índice de expiração. A própria gravação não tem como se medir.
// O valor só entra na linha de escrita, quando a requisição escreveu algo.
export const DAILY_BUCKET_ROWS_WRITTEN_PER_ROW = 2
const ANON_LIMITER_ROWS_WRITTEN = 2 * DAILY_BUCKET_ROWS_WRITTEN_PER_ROW

const DAILY_BUDGET_EXEMPT = new Set(['/auth/logout', '/auth/logout-all'])

const DAILY_BUDGET_ERROR =
  'Você atingiu o limite diário de uso. Tente de novo depois das 21h, horário de Brasília.'

/**
 * Limites diários a partir das variáveis de ambiente. Vazio ou ausente vale o
 * padrão. Um valor que não seja inteiro positivo também volta ao padrão, com erro no
 * log, para que um erro de digitação não tire o limite nem bloqueie todo mundo.
 */
export function dailyD1Limits(env: {
  D1_DAILY_ROWS_READ_PER_USER?: string
  D1_DAILY_ROWS_WRITTEN_PER_USER?: string
}): DailyLimits {
  return {
    read: rowLimit(
      'D1_DAILY_ROWS_READ_PER_USER',
      env.D1_DAILY_ROWS_READ_PER_USER,
      DAILY_D1_ROWS.read,
    ),
    written: rowLimit(
      'D1_DAILY_ROWS_WRITTEN_PER_USER',
      env.D1_DAILY_ROWS_WRITTEN_PER_USER,
      DAILY_D1_ROWS.written,
    ),
  }
}

function dailyAnonWriteLimit(
  env: { D1_DAILY_ROWS_WRITTEN_PER_ANON?: string; D1_DAILY_ROWS_WRITTEN_PER_ANON_OAUTH?: string },
  category: Category,
  shared: boolean,
): number {
  if (category === 'oauth') {
    if (shared) return DAILY_ANON_SHARED_OAUTH_WRITTEN
    return rowLimit(
      'D1_DAILY_ROWS_WRITTEN_PER_ANON_OAUTH',
      env.D1_DAILY_ROWS_WRITTEN_PER_ANON_OAUTH,
      DAILY_ANON_OAUTH_WRITTEN,
    )
  }
  if (shared) return DAILY_ANON_SHARED_WRITTEN
  return rowLimit(
    'D1_DAILY_ROWS_WRITTEN_PER_ANON',
    env.D1_DAILY_ROWS_WRITTEN_PER_ANON,
    DAILY_ANON_WRITTEN,
  )
}

function rowLimit(name: string, raw: string | undefined, fallback: number): number {
  const value = raw?.trim()
  if (!value) return fallback
  const limit = /^\d+$/.test(value) ? Number(value) : NaN
  if (Number.isSafeInteger(limit) && limit > 0) return limit
  console.error(`[limits] ${name} inválido (${JSON.stringify(raw)}): usando ${fallback}.`)
  return fallback
}

function dailyBudgetRetryAfter(now = Math.floor(Date.now() / 1000)): number {
  return dayStart(now) + DAY_SECONDS - now
}

// O lote recusado ainda pode ter saldo para um lote menor, então a mensagem não diz que
// o limite acabou.
const DAILY_BATCH_BUDGET_ERROR =
  'Este lote passa do seu limite diário de escrita. Envie menos palpites ou tente depois das 21h, horário de Brasília.'

function dailyBudgetExceededResponse(
  c: Context<AppContext>,
  now = Math.floor(Date.now() / 1000),
  message = DAILY_BUDGET_ERROR,
): Response {
  c.header('Retry-After', String(dailyBudgetRetryAfter(now)))
  return c.json({ error: message }, 429)
}

async function dailyBucketKeys(secret: string, userId: string): Promise<DailyKeys> {
  const [read, written] = await Promise.all([
    bucketKey(secret, `d1_read:user:${userId}`),
    bucketKey(secret, `d1_written:user:${userId}`),
  ])
  return { read, written }
}

/**
 * Saldo de escrita que ainda resta ao usuário no dia UTC atual.
 */
async function remainingDailyWrites(
  db: D1Database,
  writtenKey: string,
  writtenLimit: number,
  now = Math.floor(Date.now() / 1000),
): Promise<number> {
  const row = await db
    .prepare(
      `SELECT hits FROM request_limits
      WHERE bucket_key = ? AND window_start >= ?`,
    )
    .bind(writtenKey, dayStart(now))
    .first<{ hits: number }>()
  return Math.max(0, writtenLimit - (row?.hits ?? 0))
}

/**
 * Recusa o lote antes da gravação quando as instruções planejadas passam do saldo
 * restante de escrita do usuário. Cada instrução planejada conta como 1 unidade
 * antes da execução, e o desconto real segue vindo do rows_written medido no fim.
 */
export async function enforceDailyWriteBudget(
  c: Context<AppContext>,
  plannedStatements: number,
): Promise<Response | null> {
  if (plannedStatements <= 0) return null
  const writtenKey = c.get('dailyKeys')?.written
  if (!writtenKey) return null
  const db = c.get('limiterDb') ?? c.env.DB
  const now = Math.floor(Date.now() / 1000)
  try {
    const remaining = await remainingDailyWrites(db, writtenKey, dailyD1Limits(c.env).written, now)
    if (plannedStatements > remaining) {
      return dailyBudgetExceededResponse(c, now, DAILY_BATCH_BUDGET_ERROR)
    }
    return null
  } catch (error) {
    logError(
      c.env.AE,
      'security_storage_error',
      '[limits] Orçamento diário do D1 indisponível:',
      error,
      { blobs: ['request_limits', 'daily_d1'] },
    )
    return c.json({ error: 'Controle de requisições indisponível' }, 503)
  }
}

/**
 * Soma ao balde do dia as linhas da requisição. Um balde de outro dia recomeça do
 * valor desta requisição. Só grava a linha com uso positivo, numa só consulta, e
 * nada quando a requisição não leu nem escreveu. A linha de escrita leva também o
 * custo da própria gravação, de cada linha gravada nesta consulta.
 *
 * O `usage` só tem o que passou pelo `DB` medido até aqui. Uma consulta feita com ele
 * depois da resposta, como dentro de `ctx.waitUntil`, e as feitas por
 * `db.withSession()` ficam fora do balde. Hoje nenhuma rota faz isso.
 */
export async function chargeDailyBudget(
  db: D1Database,
  keys: DailyKeys,
  usage: D1RowUsage,
  now = Math.floor(Date.now() / 1000),
): Promise<void> {
  const charges: [key: string, hits: number][] = []
  if (usage.rowsRead > 0) charges.push([keys.read, usage.rowsRead])
  if (usage.rowsWritten > 0) {
    const bucketRows = charges.length + 1
    charges.push([keys.written, usage.rowsWritten + bucketRows * DAILY_BUCKET_ROWS_WRITTEN_PER_ROW])
  }
  if (charges.length === 0) return
  await upsertDailyCharges(db, charges, now)
}

async function upsertDailyCharges(
  db: D1Database,
  charges: [key: string, hits: number][],
  now = Math.floor(Date.now() / 1000),
): Promise<void> {
  const start = dayStart(now)
  const end = start + DAY_SECONDS
  await db
    .prepare(
      `INSERT INTO request_limits (bucket_key, window_start, hits, expires_at)
      VALUES ${charges.map(() => '(?, ?, ?, ?)').join(', ')}
      ON CONFLICT (bucket_key) DO UPDATE SET
        hits = CASE WHEN request_limits.window_start >= excluded.window_start
          THEN request_limits.hits + excluded.hits ELSE excluded.hits END,
        window_start = MAX(request_limits.window_start, excluded.window_start),
        expires_at = MAX(request_limits.expires_at, excluded.expires_at)`,
    )
    .bind(...charges.flatMap(([key, hits]) => [key, start, hits, end]))
    .run()
}

/**
 * Normaliza o IP usado como identidade anônima. IPv4 fica como está. IPv6 é
 * agrupado pelo prefixo /64, que é o que um único cliente costuma receber: contar
 * por endereço completo daria 2^64 baldes a quem controla um /64. Endereço
 * IPv4-mapped (::ffff:a.b.c.d) vira o IPv4. Valor que não parece IPv6 volta igual.
 */
export function ipBucketIdentity(ip: string): string {
  const value = ip.trim().toLowerCase()
  if (!value.includes(':')) return value
  const mapped = value.match(/^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/)
  if (mapped) return mapped[1]
  const hextets = expandIpv6(value)
  if (!hextets) return value
  return `${hextets
    .slice(0, 4)
    .map((h) => parseInt(h, 16).toString(16))
    .join(':')}::/64`
}

function toHextets(part: string): string[] | null {
  if (!part) return []
  const out: string[] = []
  for (const piece of part.split(':')) {
    if (piece.includes('.')) {
      const octets = piece.split('.').map(Number)
      if (octets.length !== 4 || octets.some((o) => !Number.isInteger(o) || o < 0 || o > 255))
        return null
      out.push(
        ((octets[0] << 8) | octets[1]).toString(16),
        ((octets[2] << 8) | octets[3]).toString(16),
      )
    } else if (/^[0-9a-f]{1,4}$/.test(piece)) {
      out.push(piece)
    } else {
      return null
    }
  }
  return out
}

function expandIpv6(value: string): string[] | null {
  const halves = value.split('::')
  if (halves.length > 2) return null
  const head = toHextets(halves[0])
  const tail = halves.length === 2 ? toHextets(halves[1]) : []
  if (!head || !tail) return null
  if (halves.length === 1) return head.length === 8 ? head : null
  const missing = 8 - head.length - tail.length
  if (missing < 1) return null
  return [...head, ...Array<string>(missing).fill('0'), ...tail]
}

async function hmacHex(secret: string, value: string): Promise<string> {
  const key = await importHmacKey(secret)
  const signature = await crypto.subtle.sign(HMAC_SHA256, key, new TextEncoder().encode(value))
  return hexEncode(signature)
}

export function bucketKey(secret: string, identity: string): Promise<string> {
  return hmacHex(secret, identity)
}

// Compara os HMACs dos dois valores, byte a byte, sem sair no primeiro byte diferente.
export async function sameSecret(provided: string, expected: string): Promise<boolean> {
  const [a, b] = await Promise.all([hmacHex(expected, provided), hmacHex(expected, expected)])
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

/**
 * Identidade de uma requisição sem sessão válida.
 *
 * - Proxy com segredo válido: IP do visitante repassado pelo proxy.
 * - Subrequest de Worker sem segredo válido: balde anônimo compartilhado, porque
 *   o CF-Connecting-IP é o endereço de saída da Cloudflare, igual para todos. O
 *   balde é separado por origem: o próprio front (`frontend`) ou qualquer outro
 *   Worker (`worker`).
 * - Acesso direto: CF-Connecting-IP. Headers do proxy sem o segredo são ignorados.
 *
 * IPv6 conta pelo prefixo /64 (ver ipBucketIdentity).
 */
export async function anonymousIdentity(
  c: Context<AppContext>,
): Promise<{ identity: string; shared: boolean }> {
  const secret = c.env.PROXY_SHARED_SECRET
  const providedSecret = c.req.header(PROXY_SECRET_HEADER)
  const forwardedIp = c.req.header(CLIENT_IP_HEADER)?.trim()
  if (
    secret &&
    providedSecret &&
    forwardedIp &&
    IP_PATTERN.test(forwardedIp) &&
    (await sameSecret(providedSecret, secret))
  ) {
    return { identity: `ip:${ipBucketIdentity(forwardedIp)}`, shared: false }
  }
  const connectingIp = c.req.header('CF-Connecting-IP')
  const workerZone = c.req.header('CF-Worker')
  if (workerZone || connectingIp === WORKER_EGRESS_IP) {
    const source = isFrontendZone(workerZone, c.env.FRONTEND_URL, c.env.FRONTEND_WORKER_ZONE)
      ? 'frontend'
      : 'worker'
    return { identity: `proxy:anonymous:${source}`, shared: source === 'frontend' }
  }
  return {
    identity: `ip:${connectingIp ? ipBucketIdentity(connectingIp) : 'local'}`,
    shared: false,
  }
}

// O CF-Worker traz a zona do Worker que fez o subrequest. É do próprio front quando
// é igual ao host do FRONTEND_URL, ou a um domínio pai dele, ou ao FRONTEND_WORKER_ZONE.
// Esse é o `<projeto>.pages.dev` que a Cloudflare preenche no proxy do Pages. A
// comparação com o FRONTEND_WORKER_ZONE é exata, sem sufixo, e valor vazio não casa
// nada.
function isFrontendZone(
  zone: string | undefined,
  frontendUrl: string | undefined,
  frontendWorkerZone: string | undefined,
): boolean {
  const value = zone?.trim().toLowerCase()
  if (!value) return false
  const pagesZone = frontendWorkerZone?.trim().toLowerCase()
  if (pagesZone && value === pagesZone) return true
  if (!frontendUrl) return false
  let host: string
  try {
    host = new URL(frontendUrl).hostname.toLowerCase()
  } catch {
    return false
  }
  return value === host || host.endsWith(`.${value}`)
}

function requestCategory(path: string, isRead: boolean): AnonymousCategory {
  if (
    path.startsWith('/auth/google') ||
    path.startsWith('/auth/callback') ||
    path.startsWith('/auth/passkeys/login')
  ) {
    return 'oauth'
  }
  return isRead ? 'read' : 'write'
}

// Sessão válida usa o usuário, exceto na revogação, que usa o hash do token.
// O IP do proxy do Pages não identifica o visitante.
async function requestBucket(
  c: Context<AppContext>,
  userId: string | null,
  isRead: boolean,
): Promise<{ category: Category; identity: string; limit: number; shared: boolean }> {
  const category = requestCategory(c.req.path, isRead)
  if (!userId) {
    const { identity, shared } = await anonymousIdentity(c)
    return {
      category,
      identity,
      limit: (shared ? SHARED_PROXY_LIMITS : LIMITS)[category],
      shared,
    }
  }
  const token = getCookie(c, cookieName(c.env, 'session'))
  if (token && c.req.method === 'POST' && DAILY_BUDGET_EXEMPT.has(c.req.path)) {
    const identity = `session:${await sessionHash(token)}`
    return { category: 'revocation', identity, limit: LIMITS.revocation, shared: false }
  }
  return { category, identity: `user:${userId}`, limit: LIMITS[category], shared: false }
}

export const requestLimits = createMiddleware<AppContext>(async (c, next) => {
  if (c.req.path === '/health' || c.req.method === 'OPTIONS') return next()
  const isRead = c.req.method === 'GET' || c.req.method === 'HEAD'
  const origin = c.req.header('Origin')
  if (!isRead && origin && origin !== c.env.FRONTEND_URL && origin !== safeOrigin(c.env.BASE_URL)) {
    return c.json({ error: 'Origem não autorizada' }, 403)
  }

  // Daqui em diante as consultas da sessão e do handler passam pelo medidor. As do
  // próprio limitador usam `db`, sem medidor, e ficam fora do orçamento. O env é
  // copiado, porque o objeto original serve a outras requisições.
  const db = c.env.DB
  const usage: D1RowUsage = { rowsRead: 0, rowsWritten: 0 }
  c.env = { ...c.env, DB: meterD1Rows(db, usage) }
  c.set('limiterDb', db)

  const session = await resolveSession(c)
  const userId = session && 'payload' in session ? session.payload.sub : null
  const { category, identity, limit, shared } = await requestBucket(c, userId, isRead)
  let daily: DailyKeys | null = null
  let anonDailyKey: string | null = null

  // Um só instante para a checagem e o Retry-After, que não podem cair em dias diferentes.
  const now = Math.floor(Date.now() / 1000)
  try {
    const budgetedUserId = nonAdminUserId(session, c.env)
    let budget: DailyBudget | null = null
    if (budgetedUserId) {
      daily = await dailyBucketKeys(c.env.JWT_SECRET, budgetedUserId)
      c.set('dailyKeys', daily)
      if (!DAILY_BUDGET_EXEMPT.has(c.req.path)) {
        budget = { keys: daily, limits: dailyD1Limits(c.env) }
      }
    } else if (!userId) {
      const anonPrefix = category === 'oauth' ? 'd1_written_oauth' : 'd1_written'
      anonDailyKey = await bucketKey(c.env.JWT_SECRET, `${anonPrefix}:${identity}`)
      budget = { key: anonDailyKey, limit: dailyAnonWriteLimit(c.env, category, shared) }
    }
    const key = await bucketKey(c.env.JWT_SECRET, `${category}:${identity}`)
    const verdict = await consumeWithinBudget(db, budget, key, limit, now)
    if (verdict === 'budget') return dailyBudgetExceededResponse(c, now)
    if (verdict === 'rate') {
      c.header('Retry-After', String(WINDOW_SECONDS - (now % WINDOW_SECONDS)))
      return c.json({ error: 'Muitas requisições. Tente novamente em instantes.' }, 429)
    }
  } catch (error) {
    logError(
      c.env.AE,
      'security_storage_error',
      '[limits] Contador de requisições indisponível:',
      error,
      { blobs: ['request_limits', category] },
    )
    if (category !== 'read') return c.json({ error: 'Controle de requisições indisponível' }, 503)
  }

  await next()

  if (daily) {
    const readCharge =
      usage.rowsRead > 0 || usage.rowsWritten === 0
        ? usage.rowsRead + DAILY_READ_COST_PER_REQUEST
        : 0
    await settleDailyBudget(c, daily, { rowsRead: readCharge, rowsWritten: usage.rowsWritten })
  } else if (anonDailyKey) {
    await settleAnonymousDailyBudget(c, anonDailyKey, usage.rowsWritten + ANON_LIMITER_ROWS_WRITTEN)
  }
})

async function settleDailyBudget(
  c: Context<AppContext>,
  daily: DailyKeys,
  usage: D1RowUsage,
): Promise<void> {
  const charge = chargeDailyBudget(c.get('limiterDb') ?? c.env.DB, daily, usage).catch((error) =>
    logError(
      c.env.AE,
      'security_storage_error',
      '[limits] Orçamento diário do D1 indisponível:',
      error,
      { blobs: ['request_limits', 'daily_d1'] },
    ),
  )
  // A gravação espera a cobrança para que a próxima já encontre o saldo descontado.
  await deferOrAwait(c, charge)
}

async function settleAnonymousDailyBudget(
  c: Context<AppContext>,
  key: string,
  written: number,
): Promise<void> {
  const charge = upsertDailyCharges(c.get('limiterDb') ?? c.env.DB, [[key, written]]).catch(
    (error) =>
      logError(
        c.env.AE,
        'security_storage_error',
        '[limits] Orçamento diário do D1 indisponível:',
        error,
        { blobs: ['request_limits', 'daily_d1'] },
      ),
  )
  await deferOrAwait(c, charge)
}

function deferOrAwait(c: Context<AppContext>, task: Promise<unknown>): Promise<void> {
  if (c.req.method === 'GET' || c.req.method === 'HEAD') {
    try {
      c.executionCtx.waitUntil(task)
      return Promise.resolve()
    } catch {
      return task.then(() => undefined)
    }
  }
  return task.then(() => undefined)
}

function safeOrigin(url: string | undefined): string | null {
  if (!url) return null
  try {
    return new URL(url).origin
  } catch {
    return null
  }
}

export async function clearExpiredSecurityRecords(db: D1Database): Promise<void> {
  const now = Math.floor(Date.now() / 1000)
  await db.batch([
    db.prepare('DELETE FROM request_limits WHERE expires_at <= ?').bind(now),
    db.prepare('DELETE FROM revoked_sessions WHERE expires_at <= ?').bind(now),
  ])
}
