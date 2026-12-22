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
  exactLine: string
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

function exactCardLine(scorers: RoundStanding[]): string {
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
    exactLine: exactCardLine(scorers),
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
  const exacts =
    data.exact > 0
      ? ''
      : data.exactLine === 'Ninguém cravou o placar'
        ? ' Ninguém cravou o placar.'
        : ''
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

function drawZoarBlock(
  ctx: CanvasRenderingContext2D,
  label: string,
  value: string,
  y: number,
  accent: boolean,
  step: number,
): number {
  const W = SHARE_CARD_WIDTH
  ctx.textAlign = 'left'
  ctx.fillStyle = accent ? LIME : ASH
  ctx.font = `700 26px ${FONT}`
  ctx.fillText(label, PAD, y)
  ctx.fillStyle = BONE
  ctx.font = `600 36px ${FONT}`
  ctx.fillText(truncate(ctx, value, W - PAD * 2), PAD, y + 44)
  return y + step
}

/** Pinta o cartão inteiro no contexto. Coordenadas absolutas em 1080×1350. */
export function drawRoundShareCard(ctx: CanvasRenderingContext2D, data: RoundShareCardData): void {
  const W = SHARE_CARD_WIDTH
  const H = SHARE_CARD_HEIGHT

  ctx.fillStyle = INK
  ctx.fillRect(0, 0, W, H)

  drawEyebrow(ctx, data.groupName)

  ctx.textAlign = 'center'
  if (data.isRoundLeader) {
    ctx.fillStyle = LIME
    ctx.font = `800 40px ${FONT}`
    ctx.fillText('REI DA RODADA', W / 2, 226)
  } else if (data.isRoundLantern) {
    ctx.fillStyle = ASH
    ctx.font = `800 40px ${FONT}`
    ctx.fillText('LANTERNA DA RODADA', W / 2, 226)
  }

  ctx.fillStyle = ASH
  ctx.font = `700 34px ${FONT}`
  ctx.fillText(data.roundLabel.toUpperCase(), W / 2, 280)

  const showStreak = badgeStreak(data) !== null
  const heroY = showStreak ? 440 : 470
  ctx.textBaseline = 'middle'
  ctx.fillStyle = LIME
  ctx.font = `800 300px ${FONT}`
  ctx.fillText(formatPoints(data.points), W / 2, heroY)
  ctx.strokeStyle = LIME
  ctx.lineWidth = 6
  hline(ctx, W / 2 - 110, heroY + (showStreak ? 168 : 176), W / 2 + 110)

  ctx.textBaseline = 'alphabetic'
  ctx.fillStyle = ASH
  ctx.font = `500 36px ${FONT}`
  ctx.fillText(
    data.points === 1 ? 'ponto na rodada' : 'pontos na rodada',
    W / 2,
    heroY + (showStreak ? 226 : 240),
  )
  ctx.fillStyle = BONE
  ctx.font = `600 36px ${FONT}`
  ctx.fillText(`${data.position}º de ${data.total} na rodada`, W / 2, heroY + (showStreak ? 276 : 294))
  ctx.fillStyle = ASH
  ctx.font = `500 30px ${FONT}`
  ctx.fillText(statsLine(data), W / 2, heroY + (showStreak ? 322 : 342))

  if (showStreak && data.streak !== undefined) {
    ctx.font = `500 24px ${FONT}`
    const [sequence, rule] = streakLabel(data.streak).split(' com ')
    ctx.fillText(sequence, W / 2, 780)
    ctx.fillText(`com ${rule}`, W / 2, 810)
  }

  const dividerY = showStreak ? 850 : 820
  ctx.strokeStyle = BORDER
  ctx.lineWidth = 2
  hline(ctx, PAD, dividerY, W - PAD)

  ctx.textBaseline = 'alphabetic'
  const blocks =
    [data.kingLine, data.lanternLine, data.doubledExactLine].filter(Boolean).length + 1
  const step = blocks > 3 ? ZOAR_STEP_TIGHT : ZOAR_STEP
  let y = dividerY + 56
  if (data.kingLine) {
    y = drawZoarBlock(ctx, 'REI DA RODADA', data.kingLine, y, true, step)
  }
  if (data.lanternLine) {
    y = drawZoarBlock(ctx, 'LANTERNA', data.lanternLine, y, false, step)
  }
  if (data.doubledExactLine) {
    y = drawZoarBlock(ctx, 'JOGO EM DOBRO CRAVADO', data.doubledExactLine, y, true, step)
  }
  drawZoarBlock(
    ctx,
    'CRAVARAM O PLACAR',
    data.exactLine,
    y,
    data.exactLine !== 'Ninguém cravou o placar',
    step,
  )

  drawFooter(ctx, data.notice ?? 'dispute o topo da classificação', data.domain)
}

/** Renderiza o cartão num PNG. `null` quando o canvas não existe (jsdom). */
export function renderRoundShareCardBlob(data: RoundShareCardData): Promise<Blob | null> {
  return renderCardBlob((ctx) => drawRoundShareCard(ctx, data))
}
