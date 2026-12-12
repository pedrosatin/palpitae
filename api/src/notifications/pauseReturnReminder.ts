import type { AnalyticsEngineDataset, D1Database } from '@cloudflare/workers-types'
import { preseasonPendingSql } from '../competitions/preseason'
import { googleSubOf, hasPilotAccess } from '../auth/permissions'
import { notBannedSql } from '../groups/ranking'
import { isoSeconds } from '../matches/matchUpsert'
import { hashUserId, logEvent } from '../observability/events'
import type { Env } from '../types'
import { EmailError, sendEmail } from './email'
import {
  MailjetError,
  type MailjetCredentials,
  isTransientMailjetError,
  sendMailjetEmail,
} from './mailjet'
import {
  type PauseReturnDigest,
  type PauseReturnGroup,
  buildPauseReturnHtml,
  buildPauseReturnText,
  pauseReturnSubject,
} from './pauseReturnEmail'
import { REMINDER_TIME_ZONE } from './reminderEmail'
import { RESEND_FETCH_BUDGET } from './roundReminder'
import { signUnsubToken } from './unsubscribeToken'

const APP_URL = 'https://palpitae.com.br'
const DAY_MS = 24 * 60 * 60 * 1000
const MAX_SEND_ATTEMPTS = 3

/** Gap mínimo em dias entre jogos consecutivos para contar como pausa (janela FIFA). */
export const PAUSE_GAP_DAYS = 21

export type FetchBudgetState = { used: number; max: number }

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

class SubrequestBudgetError extends Error {
  constructor() {
    super('Teto de subrequests da execução atingido')
    this.name = 'SubrequestBudgetError'
  }
}

class UnsubscribedError extends Error {
  constructor() {
    super('Usuário descadastrado')
    this.name = 'UnsubscribedError'
  }
}

class UncertainResendError extends Error {
  readonly cause: unknown
  readonly budgetExhausted: boolean
  constructor(cause: unknown, budgetExhausted = false) {
    super('Entrega no Resend incerta')
    this.name = 'UncertainResendError'
    this.cause = cause
    this.budgetExhausted = budgetExhausted
  }
}

const ZONE_FORMAT = new Intl.DateTimeFormat('en-US', {
  timeZone: REMINDER_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
  weekday: 'short',
})

function zonedParts(instantMs: number): Record<string, string | number> {
  const parts: Record<string, string | number> = {}
  for (const { type, value } of ZONE_FORMAT.formatToParts(new Date(instantMs))) {
    if (type === 'weekday') parts.weekday = value
    else if (type !== 'literal') parts[type] = Number(value)
  }
  return parts
}

function zonedWallClockMs(instantMs: number): number {
  const parts = zonedParts(instantMs)
  return Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    Number(parts.hour),
    Number(parts.minute),
    Number(parts.second),
    new Date(instantMs).getUTCMilliseconds(),
  )
}

function zonedDate(instantMs: number): string {
  return new Date(zonedWallClockMs(instantMs)).toISOString().slice(0, 10)
}

/** Segunda-feira (YYYY-MM-DD) da semana BRT que contém `instantMs`. */
export function brtWeekMonday(instantMs: number): string {
  const parts = zonedParts(instantMs)
  const weekday = String(parts.weekday)
  const offsetFromMonday: Record<string, number> = {
    Mon: 0,
    Tue: 1,
    Wed: 2,
    Thu: 3,
    Fri: 4,
    Sat: 5,
    Sun: 6,
  }
  const back = offsetFromMonday[weekday] ?? 0
  const dayMs = Date.parse(`${zonedDate(instantMs)}T00:00:00Z`) - back * DAY_MS
  return new Date(dayMs).toISOString().slice(0, 10)
}

function zonedMidnightUtcMs(date: string, hintMs: number): number {
  const wallMidnight = Date.parse(`${date}T00:00:00Z`)
  const before = wallMidnight - (zonedWallClockMs(hintMs) - hintMs)
  const after = wallMidnight - (zonedWallClockMs(before) - before)
  const candidates = [before, after].filter((candidate) => zonedDate(candidate) === date)
  return candidates.length > 0 ? Math.min(...candidates) : before
}

export type PauseReturnWeek = {
  monday: string
  startIso: string
  endIso: string
}

/** Janela [segunda 00:00 BRT, próxima segunda 00:00 BRT) em ISO UTC. */
export function pauseReturnWeek(nowMs: number): PauseReturnWeek {
  const monday = brtWeekMonday(nowMs)
  const nextMonday = new Date(Date.parse(`${monday}T00:00:00Z`) + 7 * DAY_MS)
    .toISOString()
    .slice(0, 10)
  const startMs = zonedMidnightUtcMs(monday, nowMs)
  const endMs = zonedMidnightUtcMs(nextMonday, startMs + DAY_MS)
  return {
    monday,
    startIso: isoSeconds(new Date(startMs)),
    endIso: isoSeconds(new Date(endMs)),
  }
}

/**
 * Competições com gap ≥ `PAUSE_GAP_DAYS` dias e primeiro jogo pós-gap na semana
 * BRT corrente. Só entram jogos com times definidos e sem adiamento: o calendário
 * confirmado no D1 define a semana; sem esse retorno, a consulta devolve vazio.
 */
export const PAUSE_RETURN_CANDIDATES_SQL = `WITH ordered AS (
  SELECT
    m.competition_id,
    m.start_time,
    LAG(m.start_time) OVER (
      PARTITION BY m.competition_id
      ORDER BY m.start_time ASC, m.id ASC
    ) AS prev_start
  FROM matches m
  WHERE m.postponed = 0
    AND m.home_team_id IS NOT NULL
    AND m.away_team_id IS NOT NULL
),
returns AS (
  SELECT
    o.competition_id,
    MIN(o.start_time) AS return_start
  FROM ordered o
  WHERE o.prev_start IS NOT NULL
    AND (julianday(o.start_time) - julianday(o.prev_start)) >= ${PAUSE_GAP_DAYS}
    AND o.start_time >= ?1
    AND o.start_time < ?2
  GROUP BY o.competition_id
)
SELECT
  u.id AS user_id,
  u.email AS email,
  u.provider AS provider,
  u.provider_id AS provider_id,
  g.id AS group_id,
  g.name AS group_name,
  c.id AS competition_id,
  c.name AS competition_name,
  c.visibility AS competition_visibility,
  r.return_start AS return_start
FROM returns r
JOIN competitions c ON c.id = r.competition_id AND c.status != 'finished'
  AND NOT (${preseasonPendingSql})
JOIN groups g ON g.competition_id = c.id AND g.deleted_at IS NULL
JOIN group_members gm ON gm.group_id = g.id
JOIN users u ON u.id = gm.user_id
WHERE u.email_unsubscribed_at IS NULL
  AND ${notBannedSql('gm')}
  AND NOT EXISTS (
    SELECT 1 FROM email_pause_return_sends s
    WHERE s.user_id = u.id AND s.return_week = ?3
  )
ORDER BY r.return_start ASC, u.id ASC, g.id ASC`

type CandidateRow = {
  user_id: string
  email: string
  provider: string | null
  provider_id: string | null
  group_id: string
  group_name: string
  competition_id: string
  competition_name: string
  competition_visibility: string | null
  return_start: string
}

type PilotAccess = Pick<Env, 'ADMIN_EMAIL' | 'ADMIN_GOOGLE_SUB' | 'PILOT_EMAILS'>

function withPilotAccess(rows: CandidateRow[], access: PilotAccess): CandidateRow[] {
  const allowed = new Map<string, boolean>()
  return rows.filter((row) => {
    if (row.competition_visibility !== 'pilot') return true
    let ok = allowed.get(row.user_id)
    if (ok === undefined) {
      ok = hasPilotAccess(
        { email: row.email, googleSub: googleSubOf(row.provider, row.provider_id) },
        access,
      )
      allowed.set(row.user_id, ok)
    }
    return ok
  })
}

function buildDigests(rows: CandidateRow[]): PauseReturnDigest[] {
  const byUser = new Map<string, { digest: PauseReturnDigest; seen: Set<string> }>()
  for (const row of rows) {
    let entry = byUser.get(row.user_id)
    if (!entry) {
      const digest: PauseReturnDigest = {
        userId: row.user_id,
        email: row.email,
        groups: [],
        firstStart: row.return_start,
      }
      entry = { digest, seen: new Set() }
      byUser.set(row.user_id, entry)
    }
    const key = `${row.group_id}::${row.competition_id}`
    if (entry.seen.has(key)) continue
    entry.seen.add(key)
    const group: PauseReturnGroup = {
      groupId: row.group_id,
      groupName: row.group_name,
      competitionName: row.competition_name,
      firstStart: row.return_start,
    }
    entry.digest.groups.push(group)
    if (row.return_start < entry.digest.firstStart) entry.digest.firstStart = row.return_start
  }
  return [...byUser.values()].map(({ digest }) => digest)
}

async function claimRecipients(
  db: D1Database,
  userIds: string[],
  returnWeek: string,
): Promise<Set<string>> {
  if (userIds.length === 0) return new Set()
  const result = await db
    .prepare(
      `INSERT INTO email_pause_return_sends (user_id, return_week)
       SELECT u.id, ? FROM json_each(?) j
       JOIN users u ON u.id = j.value
       WHERE u.email_unsubscribed_at IS NULL
       ON CONFLICT (user_id, return_week) DO NOTHING
       RETURNING user_id`,
    )
    .bind(returnWeek, JSON.stringify(userIds))
    .all<{ user_id: string }>()
  return new Set(result.results.map((row) => row.user_id))
}

async function releaseClaims(
  db: D1Database,
  userIds: string[],
  returnWeek: string,
): Promise<void> {
  if (userIds.length === 0) return
  try {
    await db
      .prepare(
        `DELETE FROM email_pause_return_sends
         WHERE return_week = ? AND user_id IN (SELECT value FROM json_each(?))`,
      )
      .bind(returnWeek, JSON.stringify(userIds))
      .run()
  } catch (err) {
    console.error(
      `[pauseReturnReminder] Falha ao liberar ${userIds.length} reserva(s):`,
      err,
    )
  }
}

function isTransientEmailError(err: unknown): boolean {
  const emailError = err instanceof EmailError ? err : undefined
  const status = emailError?.status ?? 0
  return !emailError?.quotaExceeded && (status === 429 || status >= 500 || status === 0)
}

function isUncertainResendOutcome(err: unknown): boolean {
  if (!(err instanceof EmailError)) return true
  return err.status === 0 || err.status >= 500 || err.status === 409
}

async function assertStillSubscribed(db: D1Database, userId: string): Promise<void> {
  const row = await db
    .prepare(`SELECT email_unsubscribed_at AS unsub FROM users WHERE id = ?`)
    .bind(userId)
    .first<{ unsub: string | null }>()
  if (!row || row.unsub != null) throw new UnsubscribedError()
}

async function sendWithRetry(
  apiKey: string,
  msg: Parameters<typeof sendEmail>[1],
  budget: FetchBudgetState,
  beforeAttempt: () => Promise<void>,
): Promise<void> {
  let everUncertain = false
  for (let attempt = 1; ; attempt++) {
    if (budget.used >= budget.max) {
      if (everUncertain) throw new UncertainResendError(new SubrequestBudgetError(), true)
      throw new SubrequestBudgetError()
    }
    try {
      await beforeAttempt()
    } catch (err) {
      if (everUncertain) throw new UncertainResendError(err)
      throw err
    }
    budget.used++
    try {
      await sendEmail(apiKey, msg)
      return
    } catch (err) {
      if (isUncertainResendOutcome(err)) everUncertain = true
      if (!isTransientEmailError(err) || attempt >= MAX_SEND_ATTEMPTS) {
        if (everUncertain) throw new UncertainResendError(err)
        throw err
      }
      if (budget.used >= budget.max) {
        if (everUncertain) throw new UncertainResendError(err, true)
        throw new SubrequestBudgetError()
      }
      const retryAfterMs = err instanceof EmailError ? err.retryAfterMs : undefined
      await sleep(retryAfterMs ?? 500 * 2 ** (attempt - 1))
    }
  }
}

function pauseReturnCorrelationId(userId: string, returnWeek: string): string {
  return `lembrete-retorno-pausa/${userId}/${returnWeek}`
}

function failureReason(err: unknown): string {
  if (err instanceof UncertainResendError) return 'resend_uncertain'
  if (err instanceof SubrequestBudgetError) return 'subrequest_budget'
  if (err instanceof MailjetError) return `mailjet_http_${err.status}`
  if (err instanceof EmailError) return err.quotaExceeded ? 'quota_exceeded' : `http_${err.status}`
  return 'unknown'
}

export type PauseReturnOptions = {
  fetchBudgetState?: FetchBudgetState
  fetchBudget?: number
  pilotAccess?: PilotAccess
  mailjet?: MailjetCredentials
}

/**
 * Envia, na semana BRT do reinício, um aviso a quem tem grupo numa competição
 * cujo calendário confirmado mostra gap ≥21 dias e o primeiro jogo pós-gap
 * nesta semana. Reusa preferência (`email_unsubscribed_at`), reserva própria
 * (`email_pause_return_sends`), teto de `fetch` e o mesmo transporte do lembrete
 * diário. Sem calendário de retorno confirmado, não envia.
 */
export async function sendPauseReturnReminders(
  db: D1Database,
  resendApiKey: string,
  ae?: AnalyticsEngineDataset,
  appUrl: string = APP_URL,
  unsub?: { secret: string; apiBaseUrl: string },
  nowMs: number = Date.now(),
  {
    fetchBudgetState,
    fetchBudget = RESEND_FETCH_BUDGET,
    pilotAccess = {},
    mailjet,
  }: PauseReturnOptions = {},
): Promise<{ fetchUsed: number }> {
  const startedAt = Date.now()
  const budget = fetchBudgetState ?? { used: 0, max: fetchBudget }
  const usedBefore = budget.used

  if (!resendApiKey.trim()) {
    console.error('[pauseReturnReminder] RESEND_API_KEY ausente: nenhum aviso enviado.')
    logEvent(ae, 'cron_pause_return_misconfig', { blobs: ['no_api_key'] })
    return { fetchUsed: 0 }
  }

  const week = pauseReturnWeek(nowMs)
  const { results } = await db
    .prepare(PAUSE_RETURN_CANDIDATES_SQL)
    .bind(week.startIso, week.endIso, week.monday)
    .all<CandidateRow>()
  const digests = buildDigests(withPilotAccess(results, pilotAccess))

  if (digests.length === 0) {
    console.info('[pauseReturnReminder] Nenhum retorno de pausa nesta semana.')
    logEvent(ae, 'cron_pause_return_reminder', { doubles: [0, 0, 0] })
    return { fetchUsed: budget.used - usedBefore }
  }

  const claimed = await claimRecipients(
    db,
    digests.map((d) => d.userId),
    week.monday,
  )
  const recipients = digests.filter((d) => claimed.has(d.userId))
  const pendingClaims = new Set(claimed)
  let sent = 0
  let failed = 0

  try {
    const apiBaseUrl = unsub?.apiBaseUrl ? unsub.apiBaseUrl.replace(/\/+$/, '') : undefined

    for (const digest of recipients) {
      const hashedId = await hashUserId(digest.userId).catch(() => '<hash-error>')
      const recordFailure = (reason: string) => {
        failed++
        logEvent(ae, 'email_pause_return_failed', {
          blobs: [hashedId, week.monday, reason],
          doubles: [digest.groups.length],
        })
      }

      try {
        let unsubToken: string | undefined
        if (unsub && apiBaseUrl) {
          unsubToken = await signUnsubToken(digest.userId, unsub.secret)
        }
        const unsubUrl = unsubToken
          ? `${apiBaseUrl}/notifications/unsubscribe?token=${unsubToken}`
          : undefined
        const subject = pauseReturnSubject(digest.groups)
        const correlationId = pauseReturnCorrelationId(digest.userId, week.monday)
        const headers = unsubUrl
          ? {
              'List-Unsubscribe': `<${unsubUrl}>`,
              'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
            }
          : undefined
        const msg = {
          to: digest.email,
          subject,
          html: buildPauseReturnHtml({ digest, subject, appUrl, unsubUrl }),
          text: buildPauseReturnText({ digest, subject, appUrl, unsubUrl }),
          headers,
          idempotencyKey: correlationId,
        }
        const beforeAttempt = () => assertStillSubscribed(db, digest.userId)

        try {
          await sendWithRetry(resendApiKey, msg, budget, beforeAttempt)
        } catch (err) {
          if (
            err instanceof UnsubscribedError ||
            err instanceof SubrequestBudgetError ||
            err instanceof UncertainResendError
          ) {
            throw err
          }
          const definitive =
            err instanceof EmailError &&
            !isTransientEmailError(err) &&
            err.status !== 409
          if (mailjet && definitive) {
            if (budget.used >= budget.max) throw new SubrequestBudgetError()
            await beforeAttempt()
            budget.used++
            try {
              await sendMailjetEmail(mailjet, msg, correlationId)
            } catch (mailjetErr) {
              if (isTransientMailjetError(mailjetErr)) {
                pendingClaims.delete(digest.userId)
                recordFailure('mailjet_uncertain')
                continue
              }
              throw mailjetErr
            }
          } else {
            throw err
          }
        }

        pendingClaims.delete(digest.userId)
        sent++
        logEvent(ae, 'email_pause_return_sent', {
          blobs: [hashedId, week.monday],
          doubles: [digest.groups.length],
        })
      } catch (err) {
        if (err instanceof UnsubscribedError) {
          void 0
        } else if (err instanceof UncertainResendError) {
          pendingClaims.delete(digest.userId)
          recordFailure(failureReason(err))
          console.error(`[pauseReturnReminder] Entrega incerta para ${hashedId}:`, err.cause)
          if (err.budgetExhausted) {
            console.error(`[pauseReturnReminder] Teto de subrequests: encerra fila.`)
            for (const rest of recipients.slice(recipients.indexOf(digest) + 1)) {
              failed++
              const restHash = await hashUserId(rest.userId).catch(() => '<hash-error>')
              logEvent(ae, 'email_pause_return_failed', {
                blobs: [restHash, week.monday, 'subrequest_budget'],
                doubles: [rest.groups.length],
              })
            }
            break
          }
        } else {
          recordFailure(failureReason(err))
          if (err instanceof SubrequestBudgetError) {
            console.error(`[pauseReturnReminder] Teto de subrequests: encerra fila.`)
            for (const rest of recipients.slice(recipients.indexOf(digest) + 1)) {
              failed++
              const restHash = await hashUserId(rest.userId).catch(() => '<hash-error>')
              logEvent(ae, 'email_pause_return_failed', {
                blobs: [restHash, week.monday, 'subrequest_budget'],
                doubles: [rest.groups.length],
              })
            }
            break
          }
          console.error(`[pauseReturnReminder] Falha ao enviar para ${hashedId}:`, err)
        }
      }
    }
  } finally {
    await releaseClaims(db, [...pendingClaims], week.monday)
  }

  logEvent(ae, 'cron_pause_return_reminder', {
    doubles: [recipients.length, sent, failed],
  })
  console.info(
    '[perf]',
    JSON.stringify({
      route: 'cron sendPauseReturnReminders',
      candidates: digests.length,
      recipients: recipients.length,
      sent,
      failed,
      return_week: week.monday,
      total_ms: Date.now() - startedAt,
    }),
  )

  return { fetchUsed: budget.used - usedBefore }
}
