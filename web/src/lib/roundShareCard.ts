/**
 * Cartão de compartilhamento da rodada. Mesmo estilo do cartão de fim de campeonato
 * (ver shareCard.ts), com os pontos do jogador como herói e o top 3 da rodada abaixo.
 * Retrato 1080×1350, desenhado num <canvas> no cliente, sem dependência nova.
 *
 * O cartão é público. Mostra só o primeiro nome dos outros membros, e um nome que
 * seja e-mail mascarado vira "Palpiteiro". Nenhum e-mail sai na imagem.
 */
import { formatPoints } from './formatPoints'
import { firstName } from './shareCard'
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
  drawFooter,
  hline,
  renderCardBlob,
  stripScheme,
  truncate,
  withSelfRow,
  type ShareRow,
} from './shareCardParts'
import {
  pointsLabel,
  STREAK_BADGE_MIN,
  streakLabel,
  postponedNotice,
  roundLeaders,
  type RoundStanding,
  type RoundTally,
} from './roundSummary'

export interface RoundShareCardData {
  groupName: string
  streak?: number
  roundLabel: string
  points: number
  position: number
  total: number
  exact: number
  correct: number
  standings: ShareRow[]
  isRoundLeader: boolean
  notice: string | null
  domain: string
}

const TOP = 3

/** Nome seguro para a imagem. E-mail mascarado da API ("ab***@dominio") não sai. */
export function cardName(display: string): string {
  if (display.includes('@')) return 'Palpiteiro'
  return firstName(display)
}

/** Traduz a classificação da rodada no dado do cartão. Puro, sem canvas. */
export function buildRoundShareCardData(input: {
  groupName: string
  streak?: number
  roundLabel: string
  standings: RoundStanding[]
  self: RoundTally & { position: number }
  postponed: number
  origin: string
}): RoundShareCardData {
  const { standings, self } = input
  const entries: ShareRow[] = standings.slice(0, TOP).map((s) => ({
    position: s.position,
    display: s.isYou ? 'Você' : cardName(s.display),
    points: s.points,
    isYou: s.isYou,
  }))
  return {
    groupName: input.groupName,
    streak: input.streak,
    roundLabel: input.roundLabel,
    points: self.points,
    position: self.position,
    total: standings.length,
    exact: self.exact,
    correct: self.correct,
    standings: withSelfRow(entries, self),
    isRoundLeader: roundLeaders(standings).some((s) => s.isYou),
    notice: postponedNotice(input.postponed),
    domain: stripScheme(input.origin),
  }
}

function statsLine(data: RoundShareCardData): string {
  const parts: string[] = []
  if (data.exact > 0) parts.push(`${data.exact} ${data.exact === 1 ? 'exato' : 'exatos'}`)
  parts.push(`${data.correct} ${data.correct === 1 ? 'resultado certo' : 'resultados certos'}`)
  return parts.join('  ·  ')
}

function badgeStreak({ streak }: RoundShareCardData): number | null {
  return streak !== undefined && streak >= STREAK_BADGE_MIN ? streak : null
}

/** Texto que acompanha a imagem no compartilhamento. */
export function roundShareText(data: RoundShareCardData): string {
  const streak = badgeStreak(data)
  const sequence = streak === null ? '' : ` ${streakLabel(streak)}.`
  const title = data.isRoundLeader ? ' Levei o título de rei da rodada.' : ''
  return `Fiz ${pointsLabel(data.points)} na ${data.roundLabel.toLowerCase()} do bolão "${data.groupName}" no Palpitae. Fiquei em ${data.position}º de ${data.total}.${title}${sequence} ${data.domain}`
}

export function roundShareFileName(roundLabel: string): string {
  const slug = roundLabel
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
  return `palpitae-${slug || 'rodada'}.png`
}

function drawHeading(ctx: CanvasRenderingContext2D, data: RoundShareCardData): void {
  const center = SHARE_CARD_WIDTH / 2
  ctx.textAlign = 'center'
  if (data.isRoundLeader) {
    ctx.fillStyle = LIME
    ctx.font = `800 40px ${FONT}`
    ctx.fillText('REI DA RODADA', center, 226)
  }

  ctx.fillStyle = ASH
  ctx.font = `700 34px ${FONT}`
  ctx.fillText(data.roundLabel.toUpperCase(), center, 280)
}

function heroLayout(hasStreak: boolean) {
  return hasStreak
    ? { heroY: 464, ruleY: 662, captionY: 728, positionY: 784, statsY: 834 }
    : { heroY: 500, ruleY: 706, captionY: 780, positionY: 840, statsY: 892 }
}

function drawHero(
  ctx: CanvasRenderingContext2D,
  data: RoundShareCardData,
  hasStreak: boolean,
): void {
  const center = SHARE_CARD_WIDTH / 2
  const layout = heroLayout(hasStreak)

  ctx.textBaseline = 'middle'
  ctx.fillStyle = LIME
  ctx.font = `800 360px ${FONT}`
  ctx.fillText(formatPoints(data.points), center, layout.heroY)
  ctx.strokeStyle = LIME
  ctx.lineWidth = 6
  hline(ctx, center - 110, layout.ruleY, center + 110)

  ctx.textBaseline = 'alphabetic'
  ctx.fillStyle = ASH
  ctx.font = `500 40px ${FONT}`
  ctx.fillText(data.points === 1 ? 'ponto na rodada' : 'pontos na rodada', center, layout.captionY)
  ctx.fillStyle = BONE
  ctx.font = `600 40px ${FONT}`
  ctx.fillText(`${data.position}º de ${data.total} na rodada`, center, layout.positionY)
  ctx.fillStyle = ASH
  ctx.font = `500 34px ${FONT}`
  ctx.fillText(statsLine(data), center, layout.statsY)
}

function drawStreakBadge(ctx: CanvasRenderingContext2D, streak: number): void {
  const center = SHARE_CARD_WIDTH / 2
  ctx.font = `500 26px ${FONT}`
  const [sequence, rule] = streakLabel(streak).split(' com ')
  ctx.fillText(sequence, center, 882)
  ctx.fillText(`com ${rule}`, center, 916)
}

function drawStandingRow(ctx: CanvasRenderingContext2D, row: ShareRow, y: number): void {
  ctx.textAlign = 'left'
  ctx.font = `700 34px ${FONT}`
  ctx.fillStyle = row.isYou || row.position === 1 ? LIME : ASH
  ctx.fillText(`${row.position}`, PAD + 8, y)
  ctx.fillStyle = row.isYou ? LIME : BONE
  ctx.font = `${row.isYou ? 700 : 500} 38px ${FONT}`
  ctx.fillText(truncate(ctx, row.display, 560), PAD + 90, y)
  ctx.textAlign = 'right'
  ctx.font = `700 38px ${FONT}`
  ctx.fillText(formatPoints(row.points), SHARE_CARD_WIDTH - PAD, y)
}

function drawStandings(ctx: CanvasRenderingContext2D, standings: ShareRow[]): void {
  ctx.strokeStyle = BORDER
  ctx.lineWidth = 2
  hline(ctx, PAD, 960, SHARE_CARD_WIDTH - PAD)

  const rows = standings.slice(0, 4)
  const rowH = rows.length > 3 ? 60 : 76
  const startY = rows.length > 3 ? 1012 : 1020
  ctx.textBaseline = 'middle'
  rows.forEach((row, i) => drawStandingRow(ctx, row, startY + i * rowH))
}

export function drawRoundShareCard(ctx: CanvasRenderingContext2D, data: RoundShareCardData): void {
  ctx.fillStyle = INK
  ctx.fillRect(0, 0, SHARE_CARD_WIDTH, SHARE_CARD_HEIGHT)

  drawEyebrow(ctx, data.groupName)
  drawHeading(ctx, data)

  const streak = badgeStreak(data)
  drawHero(ctx, data, streak !== null)
  if (streak !== null) drawStreakBadge(ctx, streak)

  drawStandings(ctx, data.standings)
  drawFooter(ctx, data.notice ?? 'dispute o topo da classificação', data.domain)
}

/** Renderiza o cartão num PNG. `null` quando o canvas não existe (jsdom). */
export function renderRoundShareCardBlob(data: RoundShareCardData): Promise<Blob | null> {
  return renderCardBlob((ctx) => drawRoundShareCard(ctx, data))
}
