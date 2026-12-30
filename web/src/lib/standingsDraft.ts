import type { Match } from '../components/MatchCard/types'
import { type PickScore } from './standingsSimulation'

export type DraftScores = ReadonlyMap<string, PickScore | null>
export type ScoreSide = keyof PickScore
export const MAX_SIMULATED_GOALS = 15

export function matchScore(match: Match): PickScore | null {
  if (match.home_score === null || match.away_score === null) return null
  return { home: match.home_score, away: match.away_score }
}

function reachableScore(score: PickScore | null, live: PickScore | null): PickScore | null {
  if (score && live && score.home >= live.home && score.away >= live.away) return score
  return live
}

export function draftScore(match: Match, pick: PickScore | null): PickScore | null {
  if (match.status === 'scheduled') return pick
  const actual = matchScore(match)
  if (match.status === 'finished') return actual
  return reachableScore(pick, actual)
}

export function draftMatches(
  matches: Match[],
  picks: ReadonlyMap<string, PickScore>,
  overrides: DraftScores,
) {
  return matches.map((match) => {
    const pick = picks.get(match.id) ?? null
    const initial = draftScore(match, pick)
    const score = overrides.has(match.id)
      ? draftScore(match, overrides.get(match.id) ?? null)
      : initial
    return { match, pick, score, adjusted: !sameScore(initial, score) }
  })
}

export type DraftMatch = ReturnType<typeof draftMatches>[number]

export function missesLivePicks(
  games: DraftMatch[],
  predictions: { match_id: string; locked?: number }[],
): boolean {
  return games.some(
    ({ match }) =>
      match.status === 'live' &&
      !predictions.some((pick) => pick.match_id === match.id && pick.locked === 1),
  )
}

function sameScore(a: PickScore | null, b: PickScore | null): boolean {
  return a?.home === b?.home && a?.away === b?.away
}

export function setDraftScore(
  scores: Map<string, PickScore | null>,
  { match, pick }: DraftMatch,
  score: PickScore,
) {
  if (sameScore(draftScore(match, pick), score)) scores.delete(match.id)
  else scores.set(match.id, score)
}

export function applyDraftMatches(games: DraftMatch[]): Match[] {
  return games.map(({ match, score }) =>
    match.status === 'finished' || score === null
      ? match
      : { ...match, status: 'finished', home_score: score.home, away_score: score.away },
  )
}

export function canStepScore(
  score: PickScore | null,
  floor: PickScore,
  side: ScoreSide,
  delta: -1 | 1,
): boolean {
  if (delta === 1) return (score ?? floor)[side] < MAX_SIMULATED_GOALS
  return score !== null && score[side] > floor[side]
}

export function stepDraftScore(
  score: PickScore | null,
  floor: PickScore,
  side: ScoreSide,
  delta: -1 | 1,
): PickScore {
  const base = score ?? floor
  const limit = Math.max(floor[side], MAX_SIMULATED_GOALS)
  return { ...base, [side]: Math.max(floor[side], Math.min(limit, base[side] + delta)) }
}

export function updateRoundDraft(
  overrides: DraftScores,
  games: DraftMatch[],
  action: 'picks' | 'clear',
): DraftScores {
  const next = new Map(overrides)
  for (const { match, pick } of games) {
    next.delete(match.id)
    if (
      action === 'clear' &&
      match.status !== 'finished' &&
      (match.status !== 'scheduled' || pick !== null)
    ) {
      next.set(match.id, null)
    }
  }
  return next
}

export function stepDraftRound(rounds: string[], round: string, delta: -1 | 1): string {
  return rounds[rounds.indexOf(round) + delta] ?? round
}
