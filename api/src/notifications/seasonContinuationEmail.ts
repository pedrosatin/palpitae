import type { Env } from '../types'
import { hashUserId, logEvent } from '../observability/events'
import { EmailError, sendEmail } from './email'
import { withoutTrailingSlashes } from './trailingSlashes'
import { signUnsubToken, unsubSigningSecret } from './unsubscribeToken'
import type { SeasonInviteRow } from '../groups/seasonContinuation'

type SeasonContinuationEnv = Pick<
  Env,
  'DB' | 'AE' | 'RESEND_API_KEY' | 'BASE_URL' | 'FRONTEND_URL' | 'UNSUBSCRIBE_SECRET' | 'JWT_SECRET'
>

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function seasonContinuationSubject(competitionName: string, season: string): string {
  return `${competitionName} ${season}: seu grupo continua no Palpitaê`
}

function buildSeasonContinuationHtml({
  competitionName,
  season,
  invites,
  appUrl,
  unsubUrl,
}: {
  competitionName: string
  season: string
  invites: Pick<SeasonInviteRow, 'group_name' | 'source_group_name'>[]
  appUrl: string
  unsubUrl?: string
}): { html: string; text: string } {
  const home = withoutTrailingSlashes(appUrl)
  const lines = invites.map((invite) => {
    const label =
      invite.group_name === invite.source_group_name
        ? invite.group_name
        : `${invite.group_name} (de ${invite.source_group_name})`
    return label
  })
  const listHtml = lines
    .map((label) => `<li style="margin: 4px 0;">${escapeHtml(label)}</li>`)
    .join('')
  const listText = lines.map((label) => `- ${label}`).join('\n')
  const subjectHint = `${competitionName} ${season}`
  const html = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(subjectHint)}</title>
</head>
<body style="margin: 0; padding: 0; background: #f3f4f6;">
  <div style="font-family: sans-serif; max-width: 520px; margin: 0 auto; padding: 24px;">
    <div style="padding: 8px 0 16px;">
      <span style="font-size: 20px; font-weight: 700; color: #111827; letter-spacing: -0.5px;">Palpitae</span>
    </div>
    <div style="background: #fff; border-radius: 12px; padding: 24px;">
      <p style="margin: 0 0 12px; font-size: 16px; color: #111827;">
        Seu grupo foi convidado para continuar no ${escapeHtml(competitionName)} ${escapeHtml(season)}.
      </p>
      <p style="margin: 0 0 8px; color: #6b7280;">Convites pendentes:</p>
      <ul style="margin: 0 0 16px; padding-left: 20px; color: #111827;">${listHtml}</ul>
      <p style="margin: 0;">
        <a href="${escapeHtml(home)}" style="color: #16a34a; font-weight: bold;">Abrir Meus grupos e aceitar &rarr;</a>
      </p>
      <p style="margin: 16px 0 0; color: #6b7280; font-size: 14px;">
        Você só entra no grupo novo se aceitar o convite.
      </p>
    </div>
    ${
      unsubUrl
        ? `<p style="margin: 16px 0 0; text-align: center; font-size: 12px;">
      <a href="${escapeHtml(unsubUrl)}" style="color: #6b7280;">Cancelar inscrição</a>
    </p>`
        : ''
    }
  </div>
</body>
</html>`
  const text =
    `Seu grupo foi convidado para continuar no ${competitionName} ${season}.\n\n` +
    `Convites pendentes:\n${listText}\n\n` +
    `Abra Meus grupos para aceitar: ${home}\n` +
    `Você só entra no grupo novo se aceitar o convite.` +
    (unsubUrl ? `\n\nCancelar inscrição: ${unsubUrl}` : '')
  return { html, text }
}

const RETRY_SECONDS = 23 * 60 * 60
const LEASE_SECONDS = 30 * 60

export async function sendSeasonContinuationEmails(
  env: SeasonContinuationEnv,
  competition: { id: string; name: string; season: string },
  userIds: string[],
  instantMs = Date.now(),
): Promise<void> {
  const apiKey = env.RESEND_API_KEY
  if (!apiKey || userIds.length === 0) return

  const db = env.DB
  const now = Math.floor(instantMs / 1000)
  const leaseCutoff = now - LEASE_SECONDS
  const retryCutoff = now - RETRY_SECONDS
  const home = withoutTrailingSlashes(env.FRONTEND_URL || 'https://palpitae.com.br')
  const api = env.BASE_URL && withoutTrailingSlashes(env.BASE_URL)
  const uniqueUserIds = [...new Set(userIds)]

  for (const userId of uniqueUserIds) {
    const claim = await db
      .prepare(
        `INSERT INTO email_season_continuation_sends
           (competition_id, user_id, first_attempt_at, last_attempt_at)
         SELECT ?, u.id, ?, ?
         FROM users u
         WHERE u.id = ? AND u.email_unsubscribed_at IS NULL
         ON CONFLICT (competition_id, user_id) DO UPDATE
           SET last_attempt_at = excluded.last_attempt_at
         WHERE sent_at IS NULL AND first_attempt_at > ? AND last_attempt_at <= ?
         RETURNING (SELECT email FROM users WHERE id = user_id) AS email`,
      )
      .bind(competition.id, now, now, userId, retryCutoff, leaseCutoff)
      .first<{ email: string }>()

    if (!claim) continue

    const { results: invites } = await db
      .prepare(
        `SELECT
           i.id,
           i.target_group_id,
           tg.name AS group_name,
           c.id AS competition_id,
           c.name AS competition_name,
           c.season,
           sg.name AS source_group_name
         FROM group_season_invites i
         JOIN groups tg ON tg.id = i.target_group_id AND tg.deleted_at IS NULL
         JOIN groups sg ON sg.id = i.source_group_id
         JOIN competitions c ON c.id = tg.competition_id
         WHERE i.user_id = ? AND i.status = 'pending' AND tg.competition_id = ?
         ORDER BY i.created_at ASC, i.id ASC`,
      )
      .bind(userId, competition.id)
      .all<SeasonInviteRow>()

    if (!invites.length) {
      await db
        .prepare(
          `DELETE FROM email_season_continuation_sends
           WHERE competition_id = ? AND user_id = ? AND sent_at IS NULL`,
        )
        .bind(competition.id, userId)
        .run()
      continue
    }

    const unsubscribeUrl = api
      ? `${api}/notifications/unsubscribe?token=${await signUnsubToken(userId, unsubSigningSecret(env))}`
      : undefined
    const subject = seasonContinuationSubject(competition.name, competition.season)
    const { html, text } = buildSeasonContinuationHtml({
      competitionName: competition.name,
      season: competition.season,
      invites,
      appUrl: home,
      unsubUrl: unsubscribeUrl,
    })

    try {
      await sendEmail(apiKey, {
        to: claim.email,
        subject,
        text,
        html,
        headers: unsubscribeUrl
          ? {
              'List-Unsubscribe': `<${unsubscribeUrl}>`,
              'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
            }
          : undefined,
        idempotencyKey: `continuar-temporada/${competition.id}/${userId}`,
      })
      await db
        .prepare(
          `UPDATE email_season_continuation_sends SET sent_at = ?
           WHERE competition_id = ? AND user_id = ? AND sent_at IS NULL`,
        )
        .bind(now, competition.id, userId)
        .run()
      logEvent(env.AE, 'email_season_continuation_sent', {
        blobs: [await hashUserId(userId).catch(() => '<hash-error>'), competition.id],
      })
    } catch (error) {
      const status = error instanceof EmailError ? error.status : 0
      logEvent(env.AE, 'email_season_continuation_failed', {
        blobs: [
          await hashUserId(userId).catch(() => '<hash-error>'),
          competition.id,
          String(status),
        ],
      })
      console.error('[seasonContinuationEmail] Falha no envio', { status })
      if (status === 401 || status === 403 || status === 429) {
        await db
          .prepare(
            `DELETE FROM email_season_continuation_sends
             WHERE competition_id = ? AND user_id = ? AND sent_at IS NULL`,
          )
          .bind(competition.id, userId)
          .run()
        break
      }
    }
  }
}
