import { notBannedSql } from '../groups/ranking'
import type { Env } from '../types'
import { hashUserId, logEvent, tryLogError } from '../observability/events'
import { EmailError } from './email'
import { MailjetError } from './mailjet'
import { ScheduleDelivery } from './scheduleDelivery'
import { withoutTrailingSlashes } from './trailingSlashes'
import { signUnsubToken, unsubSigningSecret } from './unsubscribeToken'

const BATCH_SIZE = 20
const LEASE_SECONDS = 30 * 60
const RETRY_SECONDS = 23 * 60 * 60
const eligibleMembershipSql = `g.deleted_at IS NULL
  AND gm.joined_at <= c.schedule_released_at AND ${notBannedSql('gm')}`

const activeReleaseSql = `c.preseason = 1 AND c.schedule_released_at IS NOT NULL
  AND c.schedule_notice_completed_at IS NULL AND c.visibility = 'public'`

const pendingRecipientSql = `${eligibleMembershipSql}
  AND u.email_unsubscribed_at IS NULL AND s.sent_at IS NULL AND s.mailjet_attempt_at IS NULL
  AND (s.first_attempt_at IS NULL OR s.first_attempt_at > ?1)`

type Recipient = {
  user_id: string
  competition_id: string
  competition_name: string
  season: string
}

type ScheduleReleaseEnv = Pick<
  Env,
  | 'DB'
  | 'AE'
  | 'RESEND_API_KEY'
  | 'MAILJET_API_KEY'
  | 'MAILJET_API_SECRET'
  | 'REMINDER_FETCH_BUDGET'
  | 'BASE_URL'
  | 'FRONTEND_URL'
  | 'UNSUBSCRIBE_SECRET'
  | 'JWT_SECRET'
>

async function releaseMessage(env: ScheduleReleaseEnv, row: Recipient, email: string) {
  const { competition_id, user_id, competition_name, season } = row
  const home = withoutTrailingSlashes(env.FRONTEND_URL || 'https://palpitae.com.br')
  const api = withoutTrailingSlashes(env.BASE_URL ?? '')
  const unsubscribeUrl = api
    ? `${api}/notifications/unsubscribe?token=${await signUnsubToken(user_id, unsubSigningSecret(env))}`
    : undefined
  const subject = `Saiu a tabela do ${competition_name} ${season}`
  const text = `Os jogos da primeira rodada já estão no Palpitaê. Abra Meus grupos para fazer seus palpites: ${home}`
  return {
    to: email,
    subject,
    text: unsubscribeUrl ? `${text}\n\nCancelar inscrição: ${unsubscribeUrl}` : text,
    html:
      `<p>Os jogos da primeira rodada já estão no Palpitaê.</p><p><a href="${home}">Abrir Meus grupos</a></p>` +
      (unsubscribeUrl ? `<p><a href="${unsubscribeUrl}">Cancelar inscrição</a></p>` : ''),
    headers: unsubscribeUrl
      ? {
          'List-Unsubscribe': `<${unsubscribeUrl}>`,
          'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
        }
      : undefined,
    idempotencyKey: `tabela-publicada/${competition_id}/${user_id}`,
  }
}

function releaseStatements(db: D1Database) {
  const claim = db.prepare(
    `INSERT INTO email_schedule_release_sends
       (competition_id, user_id, first_attempt_at, last_attempt_at)
     SELECT c.id, u.id, ?, ?
     FROM competitions c, users u
     WHERE c.id = ? AND u.id = ? AND ${activeReleaseSql} AND u.email_unsubscribed_at IS NULL
       AND EXISTS (
         SELECT 1 FROM group_members gm JOIN groups g ON g.id = gm.group_id
         WHERE gm.user_id = u.id AND g.competition_id = c.id AND ${eligibleMembershipSql}
       )
     ON CONFLICT (competition_id, user_id) DO UPDATE SET last_attempt_at = excluded.last_attempt_at
       WHERE sent_at IS NULL AND mailjet_attempt_at IS NULL AND first_attempt_at > ? AND last_attempt_at <= ?
     RETURNING (SELECT email FROM users WHERE id = user_id) AS email, first_attempt_at`,
  )
  const reserveMailjet = db.prepare(
    `UPDATE email_schedule_release_sends SET mailjet_attempt_at = ?
     WHERE competition_id = ? AND user_id = ? AND last_attempt_at = ?
       AND sent_at IS NULL AND mailjet_attempt_at IS NULL
       AND EXISTS (SELECT 1 FROM users u JOIN group_members gm ON gm.user_id = u.id
         JOIN groups g ON g.id = gm.group_id JOIN competitions c ON c.id = g.competition_id
         WHERE u.id = ? AND c.id = ? AND u.email_unsubscribed_at IS NULL
           AND ${eligibleMembershipSql} AND ${activeReleaseSql})
     RETURNING user_id`,
  )
  const sent = db.prepare(
    `UPDATE email_schedule_release_sends SET sent_at = ?
     WHERE competition_id = ? AND user_id = ? AND last_attempt_at = ?`,
  )
  return { claim, reserveMailjet, sent }
}

async function stopAfterFailure(
  env: ScheduleReleaseEnv,
  row: Recipient,
  now: number,
  error: unknown,
) {
  const { user_id, competition_id } = row
  const { DB: db, AE: ae } = env
  const status = error instanceof EmailError || error instanceof MailjetError ? error.status : 0
  logEvent(ae, 'email_schedule_release_failed', {
    blobs: [await hashUserId(user_id).catch(() => '<hash-error>'), competition_id, String(status)],
  })
  console.error('[scheduleRelease] Falha no envio', { status })
  if (![401, 403, 429].includes(status)) return false
  if (error instanceof EmailError) {
    await db
      .prepare(
        `DELETE FROM email_schedule_release_sends WHERE competition_id = ? AND user_id = ?
               AND first_attempt_at = ? AND last_attempt_at = ? AND sent_at IS NULL`,
      )
      .bind(competition_id, user_id, now, now)
      .run()
  }
  return true
}

async function deliverRelease(
  env: ScheduleReleaseEnv,
  row: Recipient,
  delivery: ScheduleDelivery,
  batch: ReturnType<typeof releaseStatements>,
  now: number,
) {
  const { competition_id, user_id } = row
  const recipient = await batch.claim
    .bind(now, now, competition_id, user_id, now - RETRY_SECONDS, now - LEASE_SECONDS)
    .first<{ email: string; first_attempt_at: number }>()
  if (!recipient) return false
  const message = await releaseMessage(env, row, recipient.email)
  return delivery.deliver(message, recipient.first_attempt_at === now, () =>
    batch.reserveMailjet.bind(now, competition_id, user_id, now, user_id, competition_id).first(),
  )
}

async function sendBatch(
  env: ScheduleReleaseEnv,
  results: Recipient[],
  now: number,
  delivery: ScheduleDelivery,
  accepted: D1PreparedStatement[],
) {
  const batch = releaseStatements(env.DB)
  let failedCount = 0
  for (const row of results) {
    if (!(await delivery.beforeClaim())) break
    try {
      const delivered = await deliverRelease(env, row, delivery, batch, now)
      if (delivered) {
        accepted.push(batch.sent.bind(now, row.competition_id, row.user_id, now))

        logEvent(env.AE, 'email_schedule_release_sent', {
          blobs: [await hashUserId(row.user_id).catch(() => '<hash-error>'), row.competition_id],
        })
      }
    } catch (error) {
      failedCount += 1
      if (await stopAfterFailure(env, row, now, error)) break
    }
  }
  return failedCount
}

export async function sendScheduleReleaseEmails(env: ScheduleReleaseEnv, instantMs = Date.now()) {
  const { DB: db, RESEND_API_KEY: apiKey, AE: ae } = env
  if (!apiKey) return

  const now = Math.floor(instantMs / 1000)
  const leaseCutoff = now - LEASE_SECONDS
  const retryCutoff = now - RETRY_SECONDS
  const abandonedRow = await db
    .prepare(
      `SELECT COUNT(DISTINCT c.id || ':' || u.id) AS n
     FROM competitions c
     JOIN groups g ON g.competition_id = c.id
     JOIN group_members gm ON gm.group_id = g.id
     JOIN users u ON u.id = gm.user_id
     LEFT JOIN email_schedule_release_sends s ON s.competition_id = c.id AND s.user_id = u.id
     WHERE ${activeReleaseSql} AND ${eligibleMembershipSql}
       AND u.email_unsubscribed_at IS NULL AND s.sent_at IS NULL
       AND ((s.mailjet_attempt_at IS NOT NULL AND s.mailjet_attempt_at <= ?2) OR s.first_attempt_at <= ?1)`,
    )
    .bind(retryCutoff, leaseCutoff)
    .first<{ n: number }>()
  const abandoned = abandonedRow?.n ?? 0
  if (abandoned > 0)
    tryLogError(
      ae,
      'schedule_release_abandoned_alert',
      '[scheduleRelease] Avisos sem confirmação',
      abandoned,
      { doubles: [abandoned] },
    )
  const { results } = await db
    .prepare(
      `SELECT DISTINCT u.id AS user_id, c.id AS competition_id, c.name AS competition_name, c.season
     FROM competitions c
     JOIN groups g ON g.competition_id = c.id
     JOIN group_members gm ON gm.group_id = g.id
     JOIN users u ON u.id = gm.user_id
     LEFT JOIN email_schedule_release_sends s ON s.competition_id = c.id AND s.user_id = u.id
     WHERE ${activeReleaseSql} AND ${pendingRecipientSql}
       AND (s.last_attempt_at IS NULL OR s.last_attempt_at <= ?2)
     ORDER BY s.last_attempt_at, c.id, u.id
     LIMIT ?3`,
    )
    .bind(retryCutoff, leaseCutoff, BATCH_SIZE)
    .all<Recipient>()
  if (!results.length) {
    await db
      .prepare(
        `UPDATE competitions AS c SET schedule_notice_completed_at = datetime(?, 'unixepoch')
       WHERE ${activeReleaseSql} AND NOT EXISTS (
         SELECT 1 FROM groups g
         JOIN group_members gm ON gm.group_id = g.id
         JOIN users u ON u.id = gm.user_id
         LEFT JOIN email_schedule_release_sends s ON s.competition_id = c.id AND s.user_id = u.id
         WHERE g.competition_id = c.id AND ${eligibleMembershipSql}
           AND u.email_unsubscribed_at IS NULL AND s.sent_at IS NULL
       )`,
      )
      .bind(now)
      .run()
    logEvent(ae, 'cron_schedule_release', { doubles: [0, 0, 0, abandoned] })
    return
  }

  const accepted: D1PreparedStatement[] = []
  let failedCount = 0
  try {
    failedCount = await sendBatch(env, results, now, new ScheduleDelivery(env, apiKey), accepted)
  } finally {
    if (accepted.length) await db.batch(accepted)
    logEvent(ae, 'cron_schedule_release', {
      doubles: [results.length, accepted.length, failedCount, abandoned],
    })
  }
}
