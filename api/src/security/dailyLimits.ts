import type { DailyLimits } from './requestBuckets'

const DAILY_D1_ROWS = { read: 250_000, written: 5_000 }
const DAILY_ANON_WRITTEN = 2_000
const DAILY_ANON_SHARED_WRITTEN = 10_000
const DAILY_ANON_OAUTH_WRITTEN = 1_500
const DAILY_ANON_SHARED_OAUTH_WRITTEN = 7_500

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

export function dailyAnonWriteLimit(
  env: { D1_DAILY_ROWS_WRITTEN_PER_ANON?: string; D1_DAILY_ROWS_WRITTEN_PER_ANON_OAUTH?: string },
  isOauth: boolean,
  shared: boolean,
): number {
  if (isOauth) {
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
  console.error(`[limits] ${name} inválido: usando ${fallback}.`)
  return fallback
}
