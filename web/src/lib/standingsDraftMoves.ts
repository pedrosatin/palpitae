import type { CompetitionType, TeamStanding } from './standings'
import { positionDeltas } from './standingsSimulation'
import { type StandingsZone, standingsZoneAt, standingsZones } from './standingsZones'

export type DraftMove = { row: string; name: string; delta: number; zone: string }

export function draftRowKey(group: string, team: string): string {
  return JSON.stringify([group, team])
}

function zoneMessage(zones: StandingsZone[], from: number, to: number): string {
  const former = standingsZoneAt(zones, from)
  const current = standingsZoneAt(zones, to)
  if (former === current) return ''
  if (current?.kind === 'title') return 'assume a liderança'
  if (former?.kind === 'title') return 'perde a liderança'
  if (current) return `entra no ${current.label}`
  return former ? `sai do ${former.label}` : ''
}

export function draftPositionMoves(
  before: ReadonlyMap<string, TeamStanding[]>,
  after: ReadonlyMap<string, TeamStanding[]>,
  competitionType?: CompetitionType | null,
  competitionCode?: string | null,
): DraftMove[] {
  const moves: DraftMove[] = []
  for (const [group, teams] of after) {
    const zones = standingsZones(competitionType, competitionCode, group)
    const deltas = positionDeltas(before.get(group) ?? [], teams)
    teams.forEach((team, index) => {
      const delta = deltas.get(team.team_id)
      if (!delta) return
      const position = index + 1
      moves.push({
        row: draftRowKey(group, team.team_id),
        name: team.team_name,
        delta,
        zone: zoneMessage(zones, position + delta, position),
      })
    })
  }
  return moves.sort(
    (a, b) =>
      Number(Boolean(b.zone)) - Number(Boolean(a.zone)) || Math.abs(b.delta) - Math.abs(a.delta),
  )
}

export function draftMoveSummary(moves: DraftMove[], limit = 3) {
  const visible = moves.slice(0, limit)
  const remaining = moves.length - visible.length
  if (remaining === 0) return { visible, overflow: '', overflowLabel: '' }
  return {
    visible,
    overflow: `+${remaining}`,
    overflowLabel: remaining === 1 ? 'mais 1 time' : `mais ${remaining} times`,
  }
}
