import type { Match, Prediction } from '../components/MatchCard/types'
import { drawGroupLinkFooter } from './groupLinkFooter'
import { roundShareFileName } from './roundShareCard'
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

interface PickTeam {
  name: string
  shortName: string
  logo: string | null
}

export interface RoundPick {
  home: PickTeam
  away: PickTeam
  homeScore: number
  awayScore: number
  penaltyWinner: 'home' | 'away' | null
}

export interface RoundPicksShareCardData {
  groupName: string
  roundLabel: string
  picks: RoundPick[]
  hidden: number
  domain: string
  groupLink: string | null
}

export const MAX_CARD_PICKS = 10

const ROWS_TOP = 330
const ROWS_BOTTOM = 1150
const ROW_HEIGHT_MAX = 112
const CREST = 64
const SCORE_WIDTH = 200
const CREST_TIMEOUT_MS = 3000

function team(name: string, shortName: string | null, logo: string | null): PickTeam {
  return { name, shortName: shortName || name.slice(0, 3).toUpperCase(), logo: logo || null }
}

export function buildRoundPicksShareCardData(input: {
  groupName: string
  roundLabel: string
  matches: Match[]
  predictions: ReadonlyMap<string, Prediction>
  origin: string
  groupLink?: string | null
}): RoundPicksShareCardData | null {
  const picks: RoundPick[] = []
  for (const match of input.matches) {
    const pick = input.predictions.get(match.id)
    if (!pick) continue
    picks.push({
      home: team(match.home_team_name, match.home_team_short_name, match.home_team_logo),
      away: team(match.away_team_name, match.away_team_short_name, match.away_team_logo),
      homeScore: pick.predicted_home_score,
      awayScore: pick.predicted_away_score,
      penaltyWinner:
        pick.predicted_home_score === pick.predicted_away_score
          ? (pick.predicted_penalty_winner ?? null)
          : null,
    })
  }
  if (picks.length === 0) return null
  return {
    groupName: input.groupName,
    roundLabel: input.roundLabel,
    picks: picks.slice(0, MAX_CARD_PICKS),
    hidden: Math.max(0, picks.length - MAX_CARD_PICKS),
    domain: stripScheme(input.origin),
    groupLink: input.groupLink ?? null,
  }
}

function totalPicks(data: RoundPicksShareCardData): number {
  return data.picks.length + data.hidden
}

export function roundPicksShareText(data: RoundPicksShareCardData): string {
  const count = totalPicks(data)
  const noun = count === 1 ? 'meu palpite' : 'meus palpites'
  const base = `Já fiz ${noun} da ${data.roundLabel.toLowerCase()} no bolão "${data.groupName}" no Palpitae. Quem crava mais?`
  if (data.groupLink) return `${base} Entra com a gente: ${data.groupLink}`
  return `${base} ${data.domain}`
}

export function roundPicksShareFileName(roundLabel: string): string {
  return roundShareFileName(`palpite ${roundLabel}`)
}

export function pickPenaltyLine(pick: RoundPick): string | null {
  if (!pick.penaltyWinner) return null
  const winner = pick.penaltyWinner === 'home' ? pick.home : pick.away
  return `${winner.shortName} nos pênaltis`
}

export function cardRowHeight(rows: number): number {
  if (rows === 0) return ROW_HEIGHT_MAX
  return Math.min(ROW_HEIGHT_MAX, Math.floor((ROWS_BOTTOM - ROWS_TOP) / rows))
}

export function rowsStart(rows: number, height: number): number {
  return ROWS_TOP + Math.floor((ROWS_BOTTOM - ROWS_TOP - rows * height) / 2)
}

export type CrestImages = ReadonlyMap<string, CanvasImageSource>

function drawCrest(
  ctx: CanvasRenderingContext2D,
  side: PickTeam,
  x: number,
  cy: number,
  size: number,
  crests: CrestImages,
): void {
  const image = side.logo ? crests.get(side.logo) : undefined
  if (image) {
    ctx.drawImage(image, x, cy - size / 2, size, size)
    return
  }
  ctx.fillStyle = BORDER
  ctx.beginPath()
  ctx.arc(x + size / 2, cy, size / 2, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = BONE
  ctx.font = `700 ${Math.round(size * 0.3)}px ${FONT}`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(truncate(ctx, side.shortName, size - 6), x + size / 2, cy)
}

function drawPickRow(
  ctx: CanvasRenderingContext2D,
  pick: RoundPick,
  top: number,
  height: number,
  crests: CrestImages,
): void {
  const W = SHARE_CARD_WIDTH
  const cy = top + height / 2
  const size = Math.min(CREST, height - 20)
  const nameWidth = (W - PAD * 2 - SCORE_WIDTH) / 2 - size - 16
  const fontSize = height >= 90 ? 34 : 30

  drawCrest(ctx, pick.home, PAD, cy, size, crests)
  drawCrest(ctx, pick.away, W - PAD - size, cy, size, crests)

  ctx.textBaseline = 'middle'
  ctx.fillStyle = BONE
  ctx.font = `600 ${fontSize}px ${FONT}`
  ctx.textAlign = 'left'
  ctx.fillText(truncate(ctx, pick.home.name, nameWidth), PAD + size + 16, cy)
  ctx.textAlign = 'right'
  ctx.fillText(truncate(ctx, pick.away.name, nameWidth), W - PAD - size - 16, cy)

  const penalty = pickPenaltyLine(pick)
  const scoreY = penalty ? cy - 10 : cy
  ctx.textAlign = 'center'
  ctx.fillStyle = LIME
  ctx.font = `800 ${fontSize + 14}px ${FONT}`
  ctx.fillText(`${pick.homeScore} × ${pick.awayScore}`, W / 2, scoreY)
  if (penalty) {
    ctx.fillStyle = ASH
    ctx.font = `500 20px ${FONT}`
    ctx.fillText(truncate(ctx, penalty, SCORE_WIDTH), W / 2, cy + 26)
  }
}

export function drawRoundPicksShareCard(
  ctx: CanvasRenderingContext2D,
  data: RoundPicksShareCardData,
  crests: CrestImages = new Map(),
): void {
  const W = SHARE_CARD_WIDTH

  ctx.fillStyle = INK
  ctx.fillRect(0, 0, W, SHARE_CARD_HEIGHT)

  drawEyebrow(ctx, data.groupName)

  ctx.textAlign = 'center'
  ctx.textBaseline = 'alphabetic'
  ctx.fillStyle = LIME
  ctx.font = `800 40px ${FONT}`
  ctx.fillText(totalPicks(data) === 1 ? 'MEU PALPITE' : 'MEUS PALPITES', W / 2, 226)
  ctx.fillStyle = ASH
  ctx.font = `700 34px ${FONT}`
  ctx.fillText(data.roundLabel.toUpperCase(), W / 2, 280)

  const rows = data.picks.length + (data.hidden > 0 ? 1 : 0)
  const height = cardRowHeight(rows)
  const first = rowsStart(rows, height)
  data.picks.forEach((pick, index) => {
    const top = first + index * height
    drawPickRow(ctx, pick, top, height, crests)
    if (index < data.picks.length - 1) {
      ctx.strokeStyle = BORDER
      ctx.lineWidth = 2
      hline(ctx, PAD, top + height, W - PAD)
    }
  })

  if (data.hidden > 0) {
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillStyle = ASH
    ctx.font = `500 30px ${FONT}`
    const more = data.hidden === 1 ? '+ 1 palpite no app' : `+ ${data.hidden} palpites no app`
    ctx.fillText(more, W / 2, first + data.picks.length * height + height / 2)
  }

  drawGroupLinkFooter(ctx, data)
}

function loadCrest(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const image = new Image()
    const timer = setTimeout(() => resolve(null), CREST_TIMEOUT_MS)
    image.crossOrigin = 'anonymous'
    image.onload = () => {
      clearTimeout(timer)
      resolve(image)
    }
    image.onerror = () => {
      clearTimeout(timer)
      resolve(null)
    }
    image.src = src
  })
}

async function loadCrests(data: RoundPicksShareCardData): Promise<CrestImages> {
  const sources = new Set<string>()
  for (const pick of data.picks) {
    if (pick.home.logo) sources.add(pick.home.logo)
    if (pick.away.logo) sources.add(pick.away.logo)
  }
  const entries = await Promise.all(
    [...sources].map(async (src) => [src, await loadCrest(src)] as const),
  )
  const crests = new Map<string, CanvasImageSource>()
  for (const [src, image] of entries) if (image) crests.set(src, image)
  return crests
}

export async function renderRoundPicksShareCardBlob(
  data: RoundPicksShareCardData,
): Promise<Blob | null> {
  const crests = await loadCrests(data)
  const withCrests = await renderCardBlob((ctx) =>
    drawRoundPicksShareCard(ctx, data, crests),
  ).catch(() => null)
  return withCrests ?? renderCardBlob((ctx) => drawRoundPicksShareCard(ctx, data))
}
