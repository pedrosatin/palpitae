import type { Match } from '../components/MatchCard/types'
import type { TeamStanding } from './standings'

export interface PickScore {
  home: number
  away: number
}

export interface SimulatedMatches {
  matches: Match[]
  simulated: number
  keptLive: number
  unverifiedLive: number
  withoutPick: number
}

export function applyPicksToMatches(
  matches: Match[],
  picks: ReadonlyMap<string, PickScore>,
): SimulatedMatches {
  let simulated = 0
  let keptLive = 0
  let unverifiedLive = 0
  let withoutPick = 0
  const result = matches.map((m) => {
    if (m.status === 'finished') return m
    const pick = picks.get(m.id)
    if (!pick) {
      withoutPick += 1
      return m
    }
    if (m.status === 'live' && (m.home_score === null || m.away_score === null)) {
      unverifiedLive += 1
      return m
    }
    if (
      m.status === 'live' &&
      m.home_score !== null &&
      m.away_score !== null &&
      (pick.home < m.home_score || pick.away < m.away_score)
    ) {
      keptLive += 1
      return { ...m, status: 'finished' as const }
    }
    simulated += 1
    return { ...m, status: 'finished' as const, home_score: pick.home, away_score: pick.away }
  })
  return { matches: result, simulated, keptLive, unverifiedLive, withoutPick }
}

export function positionDeltas(
  current: TeamStanding[],
  simulated: TeamStanding[],
): Map<string, number> {
  const before = new Map(current.map((t, i) => [t.team_id, i]))
  const deltas = new Map<string, number>()
  simulated.forEach((t, i) => {
    const prev = before.get(t.team_id)
    if (prev !== undefined) deltas.set(t.team_id, prev - i)
  })
  return deltas
}
