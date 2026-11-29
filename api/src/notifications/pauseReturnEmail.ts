import { REMINDER_TIME_ZONE, formatTimeBRT } from './reminderEmail'

export type PauseReturnGroup = {
  groupId: string
  groupName: string
  competitionName: string
  firstStart: string
}

export type PauseReturnDigest = {
  userId: string
  email: string
  groups: PauseReturnGroup[]
  firstStart: string
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function groupUrl(appUrl: string, groupId: string): string {
  return `${appUrl}/grupos/${groupId}`
}

const DATE_BRT_FORMAT = new Intl.DateTimeFormat('pt-BR', {
  timeZone: REMINDER_TIME_ZONE,
  weekday: 'long',
  day: 'numeric',
  month: 'long',
})

function formatDateBRT(isoUtc: string): string {
  return DATE_BRT_FORMAT.format(new Date(isoUtc))
}

export function pauseReturnSubject(groups: PauseReturnGroup[]): string {
  const names = [...new Set(groups.map((g) => g.competitionName))]
  if (names.length === 1) return `${names[0]} volta esta semana`
  return `${names.length} campeonatos voltam esta semana`
}

export function buildPauseReturnHtml({
  digest,
  subject,
  appUrl,
  unsubUrl,
}: {
  digest: PauseReturnDigest
  subject: string
  appUrl: string
  unsubUrl?: string
}): string {
  const blocks = digest.groups
    .map((group) => {
      const when = `${formatDateBRT(group.firstStart)}, fecha ${formatTimeBRT(group.firstStart)}`
      const url = groupUrl(appUrl, group.groupId)
      return `
    <h3 style="margin: 24px 0 0; font-size: 16px;">${escapeHtml(group.groupName)}</h3>
    <p style="margin: 2px 0 0; color: #6b7280;">${escapeHtml(group.competitionName)}</p>
    <p style="margin: 8px 0 0;">Primeiro jogo: ${escapeHtml(when)}</p>
    <p style="margin: 4px 0 0;"><a href="${escapeHtml(url)}" style="color: #16a34a; font-weight: bold;">Abrir o grupo &rarr;</a></p>`
    })
    .join('')

  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(subject)}</title>
</head>
<body style="margin: 0; padding: 0; background: #f3f4f6;">
  <div style="font-family: sans-serif; max-width: 520px; margin: 0 auto; padding: 24px;">
    <div style="padding: 8px 0 16px;">
      <span style="font-size: 20px; font-weight: 700; color: #111827; letter-spacing: -0.5px;">Palpitae</span>
    </div>
    <h2 style="margin: 0 0 4px;">${escapeHtml(subject)}</h2>
    <p style="color: #6b7280; margin-top: 0;">O calendário confirmado no bolão marca o reinício nesta semana.</p>${blocks}
    <p style="color: #6b7280; font-size: 12px; margin-top: 32px;">
      Você está recebendo este e-mail porque participa de um grupo no Palpitae.${
        unsubUrl
          ? `<br>Não quer mais estes lembretes? <a href="${escapeHtml(unsubUrl)}" style="color: #6b7280;">Cancelar inscrição</a>.`
          : ''
      }
    </p>
  </div>
</body>
</html>`
}

export function buildPauseReturnText({
  digest,
  subject,
  appUrl,
  unsubUrl,
}: {
  digest: PauseReturnDigest
  subject: string
  appUrl: string
  unsubUrl?: string
}): string {
  const lines = [
    subject,
    'O calendário confirmado no bolão marca o reinício nesta semana.',
  ]
  for (const group of digest.groups) {
    lines.push(
      '',
      group.groupName,
      group.competitionName,
      `Primeiro jogo: ${formatDateBRT(group.firstStart)}, fecha ${formatTimeBRT(group.firstStart)}`,
      `Abrir o grupo: ${groupUrl(appUrl, group.groupId)}`,
    )
  }
  lines.push('', 'Você está recebendo este e-mail porque participa de um grupo no Palpitae.')
  if (unsubUrl) lines.push(`Cancelar inscrição: ${unsubUrl}`)
  return lines.join('\n')
}
