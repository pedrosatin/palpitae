import { formatPoints } from './formatPoints'
import { drawGroupLinkFooter } from './groupLinkFooter'
import {
  formatMonthLabel,
  formatTurnoLabel,
  type PeriodStandingRow,
  type TurnoCut,
} from './periodStandings'
import { pointsLabel } from './roundSummary'
import { cardName, roundShareFileName } from './roundShareCard'
import {
  ASH,
  BONE,
  BORDER,
  FONT,
  INK,
  LIME,
  PAD,
  SHARE_CARD_HEIGHT,
  SHARE_CARD_WIDTH,
  drawEyebrow,
  hline,
  renderCardBlob,
  stripScheme,
  truncate,
} from './shareCardParts'

export type SharePeriod = 'mes' | 'turno-1' | 'turno-2'

export interface PeriodShareRow {
  position: number
  display: string
  points: number
  exact: number
  isYou: boolean
}

export interface PeriodShareCardData {
  groupName: string
  title: string
  subtitle: string
  label: string
  fileLabel: string
  rows: PeriodShareRow[]
  gapBeforeLast: boolean
  self: PeriodShareRow | null
  total: number
  domain: string
  groupLink: string | null
}

export const MAX_PERIOD_ROWS = 10

const HEADER_Y = 350
const ROWS_TOP = 372
const ROWS_BOTTOM = 1150
const ROW_HEIGHT_MAX = 96
const NAME_LEFT = PAD + 90
const EXACT_RIGHT = SHARE_CARD_WIDTH - PAD
const POINTS_RIGHT = EXACT_RIGHT - 170
const NAME_MAX_WIDTH = POINTS_RIGHT - 150 - NAME_LEFT

export function sharePeriodOf(period: string): SharePeriod {
  return period === 'turno-1' || period === 'turno-2' ? period : 'mes'
}

function monthName(monthKey: string): string {
  return formatMonthLabel(monthKey).split(' de ')[0].toLowerCase()
}

function periodTexts(
  period: string,
  turno: TurnoCut | null,
): { title: string; subtitle: string; label: string; fileLabel: string } {
  if (period === 'turno-1' || period === 'turno-2') {
    const label = formatTurnoLabel(period)
    const first = period === 'turno-1' ? 1 : (turno?.cut_round ?? 0) + 1
    const last = period === 'turno-1' ? turno?.cut_round : turno?.last_round
    return {
      title: `RANKING DO ${label.toUpperCase()}`,
      subtitle: turno && last ? `Rodadas ${first} a ${last}` : label,
      label,
      fileLabel: label,
    }
  }
  const month = monthName(period)
  return {
    title: `RANKING DE ${month.toUpperCase()}`,
    subtitle: `Jogos de ${formatMonthLabel(period).toLowerCase()}`,
    label: month,
    fileLabel: `${month} ${period.slice(0, 4)}`,
  }
}

export function buildPeriodShareCardData(input: {
  groupName: string
  period: string
  turno: TurnoCut | null
  standings: PeriodStandingRow[]
  members: ReadonlyArray<{ user_id: string; display_name: string }>
  currentUserId: string
  origin: string
  groupLink?: string | null
}): PeriodShareCardData | null {
  const names = new Map(input.members.map((member) => [member.user_id, member.display_name]))
  const ranked = input.standings
    .filter((row) => names.has(row.user_id))
    .map(
      (row, index): PeriodShareRow => ({
        position: index + 1,
        display:
          row.user_id === input.currentUserId ? 'Você' : cardName(names.get(row.user_id) ?? ''),
        points: row.points,
        exact: row.exact_hits,
        isYou: row.user_id === input.currentUserId,
      }),
    )
  if (ranked.every((row) => row.points === 0)) return null

  const self = ranked.find((row) => row.isYou) ?? null
  const top = ranked.slice(0, MAX_PERIOD_ROWS)
  const selfOutside = self !== null && self.position > MAX_PERIOD_ROWS
  return {
    groupName: input.groupName,
    ...periodTexts(input.period, input.turno),
    rows: selfOutside ? [...top, self] : top,
    gapBeforeLast: selfOutside && self.position > MAX_PERIOD_ROWS + 1,
    self,
    total: ranked.length,
    domain: stripScheme(input.origin),
    groupLink: input.groupLink ?? null,
  }
}

export function periodShareText(data: PeriodShareCardData): string {
  const where = data.label.endsWith('turno') ? `do ${data.label}` : `de ${data.label}`
  const base = `Ranking ${where} no bolão "${data.groupName}" no Palpitae.`
  const mine = data.self
    ? data.self.position === 1
      ? ` Tô na frente com ${pointsLabel(data.self.points)}.`
      : ` Fiquei em ${data.self.position}º de ${data.total} com ${pointsLabel(data.self.points)}.`
    : ''
  const tail = data.groupLink ? ` Entra com a gente: ${data.groupLink}` : ` ${data.domain}`
  return `${base}${mine}${tail}`
}

export function periodShareFileName(data: PeriodShareCardData): string {
  return roundShareFileName(`ranking ${data.fileLabel}`)
}

export function periodRowHeight(rows: number): number {
  if (rows === 0) return ROW_HEIGHT_MAX
  return Math.min(ROW_HEIGHT_MAX, Math.floor((ROWS_BOTTOM - ROWS_TOP) / rows))
}

function drawRow(
  ctx: CanvasRenderingContext2D,
  row: PeriodShareRow,
  top: number,
  height: number,
): void {
  const cy = top + height / 2
  const leader = row.position === 1
  const accent = row.isYou || leader
  const size = height >= 80 ? 40 : height >= 60 ? 36 : 30

  ctx.textBaseline = 'middle'
  ctx.textAlign = 'left'
  ctx.fillStyle = accent ? LIME : ASH
  ctx.font = `700 ${size}px ${FONT}`
  ctx.fillText(`${row.position}º`, PAD, cy)

  ctx.fillStyle = accent ? LIME : BONE
  ctx.font = `${row.isYou ? 700 : 500} ${size}px ${FONT}`
  ctx.fillText(truncate(ctx, row.display, NAME_MAX_WIDTH), NAME_LEFT, cy)

  ctx.textAlign = 'right'
  ctx.font = `700 ${size}px ${FONT}`
  ctx.fillText(formatPoints(row.points), POINTS_RIGHT, cy)
  ctx.fillStyle = row.isYou ? LIME : ASH
  ctx.font = `500 ${size}px ${FONT}`
  ctx.fillText(String(row.exact), EXACT_RIGHT, cy)
}

export function drawPeriodShareCard(
  ctx: CanvasRenderingContext2D,
  data: PeriodShareCardData,
): void {
  const W = SHARE_CARD_WIDTH

  ctx.fillStyle = INK
  ctx.fillRect(0, 0, W, SHARE_CARD_HEIGHT)

  drawEyebrow(ctx, data.groupName)

  ctx.textAlign = 'center'
  ctx.textBaseline = 'alphabetic'
  ctx.fillStyle = LIME
  ctx.font = `800 40px ${FONT}`
  ctx.fillText(truncate(ctx, data.title, W - PAD * 2), W / 2, 226)
  ctx.fillStyle = ASH
  ctx.font = `700 34px ${FONT}`
  ctx.fillText(data.subtitle, W / 2, 280)

  ctx.font = `700 24px ${FONT}`
  ctx.textAlign = 'left'
  ctx.fillText('#', PAD, HEADER_Y)
  ctx.fillText('NOME', NAME_LEFT, HEADER_Y)
  ctx.textAlign = 'right'
  ctx.fillText('PTS', POINTS_RIGHT, HEADER_Y)
  ctx.fillText('EXATOS', EXACT_RIGHT, HEADER_Y)

  const height = periodRowHeight(data.rows.length)
  data.rows.forEach((row, index) => {
    const top = ROWS_TOP + index * height
    const gap = data.gapBeforeLast && index === data.rows.length - 1
    ctx.strokeStyle = BORDER
    ctx.lineWidth = gap ? 4 : 2
    hline(ctx, PAD, top, W - PAD)
    drawRow(ctx, row, top, height)
  })

  drawGroupLinkFooter(ctx, data)
}

export function renderPeriodShareCardBlob(data: PeriodShareCardData): Promise<Blob | null> {
  return renderCardBlob((ctx) => drawPeriodShareCard(ctx, data))
}
