import { FONT, PAD, SHARE_CARD_WIDTH, hline, renderCardBlob, truncate } from './shareCardParts'
import { isGeneralRanking, isLeagueTable, type TeamStanding } from './standings'
import type { DraftShareContext } from './standingsDraftShare'
import { positionDeltas } from './standingsSimulation'
import { standingsZoneAt, standingsZones, type StandingsZone } from './standingsZones'

interface ShareCardData extends DraftShareContext {
  roundLabel: string
  simulated: number
  current: Map<string, TeamStanding[]>
  standings: Map<string, TeamStanding[]>
}

const HEADER_HEIGHT = 184
const TABLE_HEADER_HEIGHT = 86
const ROW_HEIGHT = 44
const FOOTER_HEIGHT = 98
const COLUMNS = [470, 520, 570, 620, 670, 730, 790, 850, 910]
const NAME_LEFT = PAD + 50
const NAME_MAX_WIDTH = 300
const COLUMN_GAP = 16
const HEADINGS = ['P', 'J', 'V', 'E', 'D', 'GP', 'GC', 'SG', '±']
const ZONE_TOKEN: Record<StandingsZone['kind'], string> = {
  title: '--color-standings-title',
  continental: '--color-standings-continental',
  relegation: '--color-standings-relegation',
}

function tableLabel(group: string): string {
  if (isLeagueTable(group)) return 'Classificação'
  if (isGeneralRanking(group)) return 'Ranking geral'
  return `Grupo ${group}`
}

export function columnEdges(widths: number[], zoneWidth: number): number[] {
  let limit = SHARE_CARD_WIDTH - PAD - (zoneWidth > 0 ? zoneWidth + COLUMN_GAP : 0)
  const edges = [...COLUMNS]
  for (let i = COLUMNS.length - 1; i >= 0; i--) {
    edges[i] = Math.min(COLUMNS[i], limit)
    limit = edges[i] - widths[i] - COLUMN_GAP
  }
  return edges
}

function drawHeader(
  ctx: CanvasRenderingContext2D,
  data: ShareCardData,
  token: (name: string) => string,
) {
  ctx.fillStyle = token('--color-warning-bg')
  ctx.fillRect(PAD, 44, SHARE_CARD_WIDTH - 2 * PAD, 60)
  ctx.fillStyle = token('--color-warning')
  ctx.font = `800 36px ${FONT}`
  ctx.fillText('Simulação · Palpitaê', PAD + 20, 86)

  ctx.fillStyle = token('--color-text-primary')
  ctx.font = `700 34px ${FONT}`
  const width = SHARE_CARD_WIDTH - 2 * PAD
  const round = truncate(ctx, data.roundLabel, width / 2)
  const groupWidth = width - ctx.measureText(round).width - 48
  const group = data.groupName ? truncate(ctx, data.groupName, groupWidth) : ''
  ctx.fillText([group, round].filter(Boolean).join(' · '), PAD, 151)
}

function drawTable(
  ctx: CanvasRenderingContext2D,
  data: ShareCardData,
  group: string,
  teams: TeamStanding[],
  top: number,
  token: (name: string) => string,
): number {
  const zones = standingsZones(data.competitionType, data.competitionCode, group)
  const deltas = positionDeltas(data.current.get(group) ?? [], teams)
  const text = token('--color-text-primary')
  const rows = teams.map((team, i) => {
    const delta = deltas.get(team.team_id) ?? 0
    return {
      team,
      zone: standingsZoneAt(zones, i + 1),
      values: [
        team.p,
        team.j,
        team.v,
        team.e,
        team.d,
        team.gf,
        team.ga,
        team.sg,
        delta > 0 ? `+${delta}` : delta,
      ].map(String),
    }
  })

  ctx.font = `700 28px ${FONT}`
  const widths = HEADINGS.map((label) => ctx.measureText(label).width)
  ctx.font = `600 26px ${FONT}`
  let zoneWidth = 0
  for (const { values, zone } of rows) {
    values.forEach((value, col) => {
      widths[col] = Math.max(widths[col], ctx.measureText(value).width)
    })
    if (zone) zoneWidth = Math.max(zoneWidth, ctx.measureText(zone.label).width)
  }
  const edges = columnEdges(widths, zoneWidth)
  const nameWidth = Math.min(NAME_MAX_WIDTH, edges[0] - widths[0] - COLUMN_GAP - NAME_LEFT)

  ctx.fillStyle = token('--color-text-secondary')
  ctx.font = `700 28px ${FONT}`
  ctx.textAlign = 'left'
  ctx.fillText(tableLabel(group), PAD, top + 36)
  ctx.textAlign = 'right'
  HEADINGS.forEach((label, i) => ctx.fillText(label, edges[i], top + 72))

  rows.forEach(({ team, zone, values }, i) => {
    const y = top + TABLE_HEADER_HEIGHT + i * ROW_HEIGHT
    ctx.strokeStyle = token('--color-border')
    hline(ctx, PAD, y, SHARE_CARD_WIDTH - PAD)
    ctx.font = `600 26px ${FONT}`
    ctx.textAlign = 'left'
    ctx.fillStyle = text
    ctx.fillText(String(i + 1), PAD, y + 32)
    ctx.fillText(truncate(ctx, team.team_name, nameWidth), NAME_LEFT, y + 32)
    ctx.textAlign = 'right'
    values.forEach((value, col) => ctx.fillText(value, edges[col], y + 32))
    if (zone) {
      ctx.fillStyle = token(ZONE_TOKEN[zone.kind])
      ctx.fillText(zone.label, SHARE_CARD_WIDTH - PAD, y + 32)
    }
  })

  return top + TABLE_HEADER_HEIGHT + teams.length * ROW_HEIGHT
}

export function renderStandingsShareCard(data: ShareCardData): Promise<Blob | null> {
  const tokens = getComputedStyle(document.documentElement)
  const token = (name: string) => tokens.getPropertyValue(name).trim()
  const tables = [...data.standings]
  const height = tables.reduce(
    (total, [, teams]) => total + TABLE_HEADER_HEIGHT + teams.length * ROW_HEIGHT,
    HEADER_HEIGHT + FOOTER_HEIGHT,
  )
  return renderCardBlob((ctx) => {
    ctx.fillStyle = token('--color-bg')
    ctx.fillRect(0, 0, SHARE_CARD_WIDTH, height)
    drawHeader(ctx, data, token)
    const bottom = tables.reduce(
      (top, [group, teams]) => drawTable(ctx, data, group, teams, top, token),
      HEADER_HEIGHT,
    )
    ctx.textAlign = 'left'
    ctx.fillStyle = token('--color-text-secondary')
    ctx.font = `600 28px ${FONT}`
    const games = data.simulated === 1 ? '1 jogo simulado' : `${data.simulated} jogos simulados`
    ctx.fillText(games, PAD, bottom + 58)
  }, height)
}
