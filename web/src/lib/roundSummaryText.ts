import { formatPoints } from './formatPoints'
import { capitalize } from './graphemes'
import { joinNames } from './groupReminder'
import {
  pointsLabel,
  roundExactScorers,
  roundLeaders,
  type DoubledExact,
  type RoundStanding,
  type RoundTally,
} from './roundSummary'

const ZOAR_NAMES = 3

export function doubledExactText(hit: DoubledExact): string {
  const { match } = hit
  return `Você cravou o jogo em dobro: ${match.home_team_name} ${match.home_score} x ${match.away_score} ${match.away_team_name}, ${pointsLabel(hit.points)}`
}

function youFirstNames(rows: RoundStanding[]): string[] {
  const ordered = [...rows.filter((r) => r.isYou), ...rows.filter((r) => !r.isYou)]
  return ordered.map((r) => (r.isYou ? 'você' : r.display))
}

export function highlightText(leaders: RoundStanding[]): string | null {
  if (leaders.length === 0) return null
  const subject = joinNames(youFirstNames(leaders), ZOAR_NAMES)
  const verb = leaders.length === 1 ? 'levou' : 'dividiram'
  return capitalize(
    `${subject} ${verb} o título de rei da rodada, com ${pointsLabel(leaders[0].points)}`,
  )
}

function exactCountText(count: number): string {
  if (count === 0) return 'ninguém cravou'
  return `${count} ${count === 1 ? 'cravou' : 'cravaram'}`
}

export function roundHeadline(
  standings: RoundStanding[] | null,
  own: RoundTally,
  pointsExact: number,
): string {
  if (!standings) return `Você fez ${pointsLabel(own.points)}`
  const parts: string[] = []
  const leaders = roundLeaders(standings)
  if (leaders.length > 0) {
    const names = joinNames(youFirstNames(leaders), ZOAR_NAMES)
    parts.push(`${leaders.length === 1 ? 'Rei' : 'Reis'}: ${names}`)
  }
  if (pointsExact > 0) parts.push(exactCountText(roundExactScorers(standings).length))
  if (parts.length === 0) return `Você fez ${pointsLabel(own.points)}`
  return capitalize(parts.join(' · '))
}

export function lanternText(lanterns: RoundStanding[]): string | null {
  if (lanterns.length === 0) return null
  const subject = joinNames(youFirstNames(lanterns), ZOAR_NAMES)
  const verb = lanterns.length === 1 ? 'ficou' : 'ficaram'
  return capitalize(
    `${subject} ${verb} com a lanterna da rodada, com ${pointsLabel(lanterns[0].points)}`,
  )
}

export function exactScorersText(scorers: RoundStanding[], pointsExact: number): string | null {
  if (pointsExact <= 0) return null
  if (scorers.length === 0) return 'Ninguém cravou o placar nesta rodada'
  const subject = joinNames(youFirstNames(scorers), ZOAR_NAMES)
  const total = scorers.reduce((sum, s) => sum + s.exact, 0)
  const exactLabel = `${formatPoints(total)} ${total === 1 ? 'placar exato' : 'placares exatos'}`
  const verb = scorers.length === 1 ? 'cravou' : 'cravaram'
  return capitalize(`${subject} ${verb} ${exactLabel}`)
}
