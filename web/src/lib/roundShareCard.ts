/**
 * Cartão de compartilhamento da rodada. Mesmo estilo do cartão de fim de campeonato
 * (ver shareCard.ts), com os pontos do jogador como herói e a zoação do grupo abaixo
 * (rei, lanterna e quem cravou). Retrato 1080×1350, desenhado num <canvas> no cliente.
 *
 * O cartão é público. Mostra só o primeiro nome dos outros membros, e um nome que
 * seja e-mail mascarado vira "Palpiteiro". Nenhum e-mail sai na imagem.
 */
import { formatPoints } from './formatPoints'
import { joinNames } from './groupReminder'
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
} from './shareCardParts'
import {
  pointsLabel,
  STREAK_BADGE_MIN,
  streakLabel,
  postponedNotice,
  roundExactScorers,
  roundLanterns,
  roundLeaders,
  type DoubledExact,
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
  kingLine: string | null
  lanternLine: string | null
  exactLine: string | null
  nobodyExact: boolean
  doubledExactLine: string | null
  isRoundLeader: boolean
  isRoundLantern: boolean
  notice: string | null
  domain: string
}

const ZOAR_NAMES = 3
const ZOAR_STEP = 96
const ZOAR_STEP_TIGHT = 86

/** Nome seguro para a imagem. E-mail mascarado da API ("ab***@dominio") não sai. */
export function cardName(display: string): string {
  if (display.includes('@')) return 'Palpiteiro'
  return firstName(display)
}

function cardNames(rows: RoundStanding[]): string {
  const ordered = [...rows.filter((r) => r.isYou), ...rows.filter((r) => !r.isYou)]
  return joinNames(
    ordered.map((r) => (r.isYou ? 'Você' : cardName(r.display))),
    ZOAR_NAMES,
  )
}

function kingCardLine(leaders: RoundStanding[]): string | null {
  if (leaders.length === 0) return null
  return `${cardNames(leaders)} · ${pointsLabel(leaders[0].points)}`
}

function lanternCardLine(lanterns: RoundStanding[]): string | null {
  if (lanterns.length === 0) return null
  return `${cardNames(lanterns)} · ${pointsLabel(lanterns[0].points)}`
}

function doubledExactCardLine(hit: DoubledExact): string {
  const { match } = hit
  return `${match.home_team_short_name} ${match.home_score} x ${match.away_score} ${match.away_team_short_name} · ${pointsLabel(hit.points)}`
}

function exactCardLine(scorers: RoundStanding[], pointsExact: number): string | null {
  if (pointsExact <= 0) return null
  if (scorers.length === 0) return 'Ninguém cravou o placar'
  return cardNames(scorers)
}

/** Traduz a classificação da rodada no dado do cartão. Puro, sem canvas. */
export function buildRoundShareCardData(input: {
  groupName: string
  streak?: number
  roundLabel: string
  standings: RoundStanding[]
  self: RoundTally & { position: number }
  postponed: number
  doubled?: DoubledExact | null
  pointsExact: number
  origin: string
}): RoundShareCardData {
  const { standings, self } = input
  const leaders = roundLeaders(standings)
  const lanterns = roundLanterns(standings)
  const scorers = roundExactScorers(standings)
  return {
    groupName: input.groupName,
    streak: input.streak,
    roundLabel: input.roundLabel,
    points: self.points,
    position: self.position,
    total: standings.length,
    exact: self.exact,
    correct: self.correct,
    kingLine: kingCardLine(leaders),
    lanternLine: lanternCardLine(lanterns),
    exactLine: exactCardLine(scorers, input.pointsExact),
    nobodyExact: input.pointsExact > 0 && scorers.length === 0,
    doubledExactLine: input.doubled ? doubledExactCardLine(input.doubled) : null,
    isRoundLeader: leaders.some((s) => s.isYou),
    isRoundLantern: lanterns.some((s) => s.isYou),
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
  const lantern = data.isRoundLantern ? ' Fiquei com a lanterna.' : ''
  const doubled = data.doubledExactLine ? ' Cravei o jogo em dobro.' : ''
  const exacts = data.nobodyExact ? ' Ninguém cravou o placar.' : ''
  return `Fiz ${pointsLabel(data.points)} na ${data.roundLabel.toLowerCase()} do bolão "${data.groupName}" no Palpitae. Fiquei em ${data.position}º de ${data.total}.${title}${lantern}${doubled}${exacts}${sequence} ${data.domain}`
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
  if (data.isRoundLeader || data.isRoundLantern) {
    ctx.fillStyle = data.isRoundLeader ? LIME : ASH
    ctx.font = `800 40px ${FONT}`
    ctx.fillText(data.isRoundLeader ? 'REI DA RODADA' : 'LANTERNA DA RODADA', center, 226)
  }

  ctx.fillStyle = ASH
  ctx.font = `700 34px ${FONT}`
  ctx.fillText(data.roundLabel.toUpperCase(), center, 280)
}

function heroLayout(hasStreak: boolean) {
  return hasStreak
    ? { heroY: 440, ruleY: 608, captionY: 666, positionY: 716, statsY: 762, dividerY: 850 }
    : { heroY: 470, ruleY: 646, captionY: 710, positionY: 764, statsY: 812, dividerY: 820 }
}

function drawHero(
  ctx: CanvasRenderingContext2D,
  data: RoundShareCardData,
  layout: ReturnType<typeof heroLayout>,
): void {
  const center = SHARE_CARD_WIDTH / 2
  ctx.textBaseline = 'middle'
  ctx.fillStyle = LIME
  ctx.font = `800 300px ${FONT}`
  ctx.fillText(formatPoints(data.points), center, layout.heroY)
  ctx.strokeStyle = LIME
  ctx.lineWidth = 6
  hline(ctx, center - 110, layout.ruleY, center + 110)

  ctx.textBaseline = 'alphabetic'
  ctx.fillStyle = ASH
  ctx.font = `500 36px ${FONT}`
  ctx.fillText(data.points === 1 ? 'ponto na rodada' : 'pontos na rodada', center, layout.captionY)
  ctx.fillStyle = BONE
  ctx.font = `600 36px ${FONT}`
  ctx.fillText(`${data.position}º de ${data.total} na rodada`, center, layout.positionY)
  ctx.fillStyle = ASH
  ctx.font = `500 30px ${FONT}`
  ctx.fillText(statsLine(data), center, layout.statsY)
}

function drawStreakBadge(ctx: CanvasRenderingContext2D, streak: number): void {
  const center = SHARE_CARD_WIDTH / 2
  ctx.font = `500 24px ${FONT}`
  const [sequence, rule] = streakLabel(streak).split(' com ')
  ctx.fillText(sequence, center, 780)
  ctx.fillText(`com ${rule}`, center, 810)
}

interface ZoarBlock {
  label: string
  value: string | null
  accent: boolean
}

function drawZoarBlock(ctx: CanvasRenderingContext2D, block: ZoarBlock, y: number): void {
  ctx.textAlign = 'left'
  ctx.fillStyle = block.accent ? LIME : ASH
  ctx.font = `700 26px ${FONT}`
  ctx.fillText(block.label, PAD, y)
  ctx.fillStyle = BONE
  ctx.font = `600 36px ${FONT}`
  ctx.fillText(truncate(ctx, block.value ?? '', SHARE_CARD_WIDTH - PAD * 2), PAD, y + 44)
}

function drawZoar(ctx: CanvasRenderingContext2D, data: RoundShareCardData, dividerY: number): void {
  const blocks: ZoarBlock[] = [
    { label: 'REI DA RODADA', value: data.kingLine, accent: true },
    { label: 'LANTERNA', value: data.lanternLine, accent: false },
    { label: 'JOGO EM DOBRO CRAVADO', value: data.doubledExactLine, accent: true },
    { label: 'CRAVARAM O PLACAR', value: data.exactLine, accent: !data.nobodyExact },
  ].filter((block) => block.value !== null)
  if (blocks.length === 0) return

  ctx.strokeStyle = BORDER
  ctx.lineWidth = 2
  hline(ctx, PAD, dividerY, SHARE_CARD_WIDTH - PAD)

  ctx.textBaseline = 'alphabetic'
  const step = blocks.length > 3 ? ZOAR_STEP_TIGHT : ZOAR_STEP
  blocks.forEach((block, index) => drawZoarBlock(ctx, block, dividerY + 56 + index * step))
}

/** Pinta o cartão inteiro no contexto. Coordenadas absolutas em 1080×1350. */
export function drawRoundShareCard(ctx: CanvasRenderingContext2D, data: RoundShareCardData): void {
  ctx.fillStyle = INK
  ctx.fillRect(0, 0, SHARE_CARD_WIDTH, SHARE_CARD_HEIGHT)

  drawEyebrow(ctx, data.groupName)
  drawHeading(ctx, data)

  const streak = badgeStreak(data)
  const layout = heroLayout(streak !== null)
  drawHero(ctx, data, layout)
  if (streak !== null) drawStreakBadge(ctx, streak)

  drawZoar(ctx, data, layout.dividerY)
  drawFooter(ctx, data.notice ?? 'dispute o topo da classificação', data.domain)
}

/** Renderiza o cartão num PNG. `null` quando o canvas não existe (jsdom). */
export function renderRoundShareCardBlob(data: RoundShareCardData): Promise<Blob | null> {
  return renderCardBlob((ctx) => drawRoundShareCard(ctx, data))
}
