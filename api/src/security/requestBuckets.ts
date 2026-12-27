export const WINDOW_SECONDS = 60
export const DAY_SECONDS = 86_400

export type DailyKeys = { read: string; written: string }
export type DailyLimits = { read: number; written: number }
export type DailyBudget = { keys: DailyKeys; limits: DailyLimits } | { key: string; limit: number }

export function dayStart(now: number): number {
  return Math.floor(now / DAY_SECONDS) * DAY_SECONDS
}

export async function consumeLimit(
  db: D1Database,
  key: string,
  limit: number,
  now = Math.floor(Date.now() / 1000),
): Promise<boolean> {
  return withinLimit(await consumeStatement(db, key, limit, now).first<{ hits: number }>(), limit)
}

function withinLimit(row: { hits: number } | null | undefined, limit: number): boolean {
  return row != null && row.hits <= limit
}

function consumeStatement(
  db: D1Database,
  key: string,
  limit: number,
  now: number,
  budget?: DailyBudget,
): D1PreparedStatement {
  const windowStart = Math.floor(now / WINDOW_SECONDS) * WINDOW_SECONDS
  let unlessExhausted = 'true'
  let budgetBinds: (string | number)[] = []
  if (budget) {
    if ('keys' in budget) {
      unlessExhausted = `NOT EXISTS (SELECT 1 FROM request_limits
        WHERE bucket_key IN (?, ?) AND window_start >= ?
          AND hits >= CASE bucket_key WHEN ? THEN ? ELSE ? END)`
      budgetBinds = [
        budget.keys.read,
        budget.keys.written,
        dayStart(now),
        budget.keys.read,
        budget.limits.read,
        budget.limits.written,
      ]
    } else {
      unlessExhausted = `NOT EXISTS (SELECT 1 FROM request_limits
        WHERE bucket_key = ? AND window_start >= ? AND hits >= ?)`
      budgetBinds = [budget.key, dayStart(now), budget.limit]
    }
  }
  return db
    .prepare(`INSERT INTO request_limits (bucket_key, window_start, hits, expires_at)
      SELECT ?, ?, 1, ? WHERE ${unlessExhausted}
      ON CONFLICT (bucket_key) DO UPDATE SET
        hits = CASE WHEN request_limits.window_start >= excluded.window_start
          THEN request_limits.hits + 1 ELSE 1 END,
        window_start = MAX(request_limits.window_start, excluded.window_start),
        expires_at = MAX(request_limits.expires_at, excluded.expires_at)
      WHERE request_limits.window_start < excluded.window_start
         OR request_limits.hits < ?
      RETURNING hits`)
    .bind(key, windowStart, windowStart + WINDOW_SECONDS, ...budgetBinds, limit)
}

export type Reservation = { key: string; amount: number }

function reserveAfterMinute(db: D1Database, { key, amount }: Reservation, now: number) {
  const start = dayStart(now)
  return db
    .prepare(`INSERT INTO request_limits (bucket_key, window_start, hits, expires_at)
    SELECT ?, ?, ?, ? WHERE changes() = 1
    ON CONFLICT (bucket_key) DO UPDATE SET
      hits = CASE WHEN request_limits.window_start >= excluded.window_start
        THEN request_limits.hits + excluded.hits ELSE excluded.hits END,
      window_start = MAX(request_limits.window_start, excluded.window_start),
      expires_at = MAX(request_limits.expires_at, excluded.expires_at)
    RETURNING hits`)
    .bind(key, start, amount, start + DAY_SECONDS)
}

function admissionBudget(budget: DailyBudget, reservation: Reservation): DailyBudget {
  const offset = reservation.amount - 1
  if (!('keys' in budget)) return { ...budget, limit: budget.limit - offset }
  const kind = reservation.key === budget.keys.read ? 'read' : 'written'
  return { keys: budget.keys, limits: { ...budget.limits, [kind]: budget.limits[kind] - offset } }
}

// Com o orçamento esgotado o balde por minuto não é gravado: a recusa por orçamento só lê.
export async function consumeWithinBudget(
  db: D1Database,
  daily: (DailyBudget & { reservation?: Reservation }) | null,
  key: string,
  limit: number,
  now: number,
): Promise<'ok' | 'budget' | 'rate'> {
  if (!daily) return (await consumeLimit(db, key, limit, now)) ? 'ok' : 'rate'
  const { reservation } = daily
  const budget = reservation ? admissionBudget(daily, reservation) : daily
  if ('key' in budget && budget.limit <= 0) return 'budget'
  const readBudget =
    'keys' in budget
      ? db
          .prepare(
            `SELECT bucket_key, hits FROM request_limits
      WHERE bucket_key IN (?, ?) AND window_start >= ?`,
          )
          .bind(budget.keys.read, budget.keys.written, dayStart(now))
      : db
          .prepare(
            `SELECT bucket_key, hits FROM request_limits
      WHERE bucket_key = ? AND window_start >= ?`,
          )
          .bind(budget.key, dayStart(now))
  const [spent, consumed, reserved] = await db.batch<{ bucket_key: string; hits: number }>([
    readBudget,
    consumeStatement(db, key, limit, now, budget),
    ...(reservation ? [reserveAfterMinute(db, reservation, now)] : []),
  ])
  const exhausted =
    'keys' in budget
      ? spent.results.some((row) =>
          row.bucket_key === budget.keys.read
            ? row.hits >= budget.limits.read
            : row.hits >= budget.limits.written,
        )
      : spent.results.some((row) => row.hits >= budget.limit)
  if (exhausted) return 'budget'
  if (!withinLimit(consumed.results[0], limit)) return 'rate'
  if (reservation && !reserved?.results.length) throw new Error('D1 reservation failed')
  return 'ok'
}
