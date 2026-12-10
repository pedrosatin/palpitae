import { notBannedSql } from '../groups/ranking'
import type { Env } from '../types'
import { hashUserId, logEvent } from '../observability/events'
import { EmailError, sendEmail } from './email'
import { signUnsubToken, unsubSigningSecret } from './unsubscribeToken'

const BATCH_SIZE = 20
const LEASE_SECONDS = 30 * 60
const RETRY_SECONDS = 23 * 60 * 60
const eligibleMembershipSql = `g.deleted_at IS NULL
  AND gm.joined_at <= c.schedule_released_at AND ${notBannedSql('gm')}`

const activeReleaseSql = `c.preseason = 1 AND c.schedule_released_at IS NOT NULL
  AND c.schedule_notice_completed_at IS NULL AND c.visibility = 'public'`

const pendingRecipientSql = `${eligibleMembershipSql}
  AND u.email_unsubscribed_at IS NULL AND s.sent_at IS NULL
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
  | 'BASE_URL'
  | 'FRONTEND_URL'
  | 'UNSUBSCRIBE_SECRET'
  | 'JWT_SECRET'
>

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
       AND s.first_attempt_at IS NOT NULL AND s.first_attempt_at <= ?1`,
    )
    .bind(retryCutoff)
    .first<{ n: number }>()
  const abandoned = abandonedRow?.n ?? 0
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
        `UPDATE competitions AS c SET schedule_notice_completed_at = datetime(?2, 'unixepoch')
       WHERE ${activeReleaseSql} AND NOT EXISTS (
         SELECT 1 FROM groups g
         JOIN group_members gm ON gm.group_id = g.id
         JOIN users u ON u.id = gm.user_id
         LEFT JOIN email_schedule_release_sends s ON s.competition_id = c.id AND s.user_id = u.id
         WHERE g.competition_id = c.id AND ${pendingRecipientSql}
       )`,
      )
      .bind(retryCutoff, now)
      .run()
    logEvent(ae, 'cron_schedule_release', { doubles: [0, 0, 0, abandoned] })
    return
  }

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
       WHERE sent_at IS NULL AND first_attempt_at > ? AND last_attempt_at <= ?
     RETURNING (SELECT email FROM users WHERE id = user_id) AS email`,
  )
  const sent = db.prepare(
    `UPDATE email_schedule_release_sends SET sent_at = ?
     WHERE competition_id = ? AND user_id = ? AND last_attempt_at = ?`,
  )
  const accepted: D1PreparedStatement[] = []
  let sentCount = 0
  let failedCount = 0
  const home = (env.FRONTEND_URL || 'https://palpitae.com.br').replace(/\/+$/, '')
  const api = env.BASE_URL?.replace(/\/+$/, '')
  let lastSend = 0
  try {
    for (const { competition_id, user_id, competition_name, season } of results) {
      const delay = lastSend + 550 - Date.now()
      if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay))

      const recipient = await claim
        .bind(now, now, competition_id, user_id, retryCutoff, leaseCutoff)
        .first<{ email: string }>()
      if (!recipient) continue

      const unsubscribeUrl = api
        ? `${api}/notifications/unsubscribe?token=${await signUnsubToken(user_id, unsubSigningSecret(env))}`
        : undefined
      const subject = `Saiu a tabela do ${competition_name} ${season}`
      const text = `Os jogos da primeira rodada já estão no Palpitaê. Abra Meus grupos para fazer seus palpites: ${home}`
      lastSend = Date.now()
      try {
        await sendEmail(apiKey, {
          to: recipient.email,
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
        })
        accepted.push(sent.bind(now, competition_id, user_id, now))
        sentCount += 1
        logEvent(ae, 'email_schedule_release_sent', {
          blobs: [await hashUserId(user_id).catch(() => '<hash-error>'), competition_id],
        })
      } catch (error) {
        const status = error instanceof EmailError ? error.status : 0
        failedCount += 1
        logEvent(ae, 'email_schedule_release_failed', {
          blobs: [
            await hashUserId(user_id).catch(() => '<hash-error>'),
            competition_id,
            String(status),
          ],
        })
        console.error('[scheduleRelease] Falha no envio', { status })
        if (status === 401 || status === 403 || status === 429) {
          await db
            .prepare(
              `DELETE FROM email_schedule_release_sends WHERE competition_id = ? AND user_id = ?
               AND first_attempt_at = ? AND last_attempt_at = ? AND sent_at IS NULL`,
            )
            .bind(competition_id, user_id, now, now)
            .run()
          break
        }
      }
    }
  } finally {
    if (accepted.length) await db.batch(accepted)
    logEvent(ae, 'cron_schedule_release', {
      doubles: [results.length, sentCount, failedCount, abandoned],
    })
  }
}
