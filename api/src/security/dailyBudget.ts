import type { Context } from 'hono'
import type { AppContext } from '../types'
import { logError } from '../observability/events'
import type { D1RowUsage } from './d1Usage'
import { dailyD1Limits } from './dailyLimits'
import { DAY_SECONDS, dayStart, type DailyKeys } from './requestBuckets'

export const DAILY_BUCKET_ROWS_WRITTEN_PER_ROW = 2

const DAILY_BUDGET_ERROR =
  'Você atingiu o limite diário de uso. Tente de novo depois das 21h, horário de Brasília.'

const DAILY_BATCH_BUDGET_ERROR =
  'Este lote passa do seu limite diário de escrita. Envie menos palpites ou tente depois das 21h, horário de Brasília.'

function dailyBudgetRetryAfter(now = Math.floor(Date.now() / 1000)): number {
  return dayStart(now) + DAY_SECONDS - now
}

export function dailyBudgetExceededResponse(
  c: Context<AppContext>,
  now = Math.floor(Date.now() / 1000),
  message = DAILY_BUDGET_ERROR,
): Response {
  c.header('Retry-After', String(dailyBudgetRetryAfter(now)))
  return c.json({ error: message }, 429)
}

export async function enforceDailyWriteBudget(
  c: Context<AppContext>,
  plannedStatements: number,
): Promise<Response | null> {
  const writtenKey = c.get('dailyKeys')?.written
  const reservation = c.get('dailyReservation')
  const extra = reservation ? plannedStatements - reservation.written : 0
  if (plannedStatements <= 0 || !writtenKey || !reservation || extra <= 0) return null
  const db = c.get('limiterDb') ?? c.env.DB
  const { now } = reservation
  try {
    const row = await db
      .prepare(`UPDATE request_limits SET hits = hits + ?
      WHERE bucket_key = ? AND window_start = ? AND hits <= ? RETURNING hits`)
      .bind(extra, writtenKey, dayStart(now), dailyD1Limits(c.env).written - extra)
      .first()
    if (!row) {
      return dailyBudgetExceededResponse(c, now, DAILY_BATCH_BUDGET_ERROR)
    }
    reservation.written += extra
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

export async function chargeDailyBudget(
  db: D1Database,
  keys: DailyKeys,
  usage: D1RowUsage,
  now = Math.floor(Date.now() / 1000),
  reservedWritten = 0,
): Promise<void> {
  const charges: [key: string, hits: number][] = []
  if (usage.rowsRead > 0) charges.push([keys.read, usage.rowsRead])
  const cost =
    usage.rowsWritten > 0 ? (usage.rowsRead > 0 ? 2 : 1) * DAILY_BUCKET_ROWS_WRITTEN_PER_ROW : 0
  const written = usage.rowsWritten + cost - reservedWritten
  if (written) charges.push([keys.written, written])
  if (charges.length === 0) return
  await upsertDailyCharges(db, charges, now)
}

export async function upsertDailyCharges(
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
        expires_at = MAX(request_limits.expires_at, excluded.expires_at)
      WHERE request_limits.window_start <= excluded.window_start`,
    )
    .bind(...charges.flatMap(([key, hits]) => [key, start, hits, end]))
    .run()
}

export async function settleDailyBudget(
  c: Context<AppContext>,
  daily: DailyKeys,
  usage: D1RowUsage,
): Promise<void> {
  const reserved = c.get('dailyReservation')
  const charge = chargeDailyBudget(
    c.get('limiterDb') ?? c.env.DB,
    daily,
    usage,
    reserved?.now,
    reserved?.written,
  ).catch((error) =>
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

export async function settleAnonymousDailyBudget(
  c: Context<AppContext>,
  key: string,
  written: number,
  now: number,
): Promise<void> {
  if (!written) return
  const charge = upsertDailyCharges(c.get('limiterDb') ?? c.env.DB, [[key, written]], now).catch(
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
