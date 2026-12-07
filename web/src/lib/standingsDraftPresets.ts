import type { MemberPrediction } from '../components/GroupPicksTab/useGroupPicksTab'
import type { Match } from '../components/MatchCard/types'
import {
  MAX_SIMULATED_GOALS,
  matchScore,
  setDraftScore,
  type DraftMatch,
  type DraftScores,
} from './standingsDraft'
import type { PickScore } from './standingsSimulation'

const AVERAGE_GOALS = 1.25
const HOME_ADVANTAGE = 1.12
const AWAY_FACTOR = 0.9
const MATCH_MINUTES = 94
const HALFTIME_MINUTES = 15

type VisiblePick = Pick<
  MemberPrediction,
  'match_id' | 'locked' | 'predicted_home_score' | 'predicted_away_score'
>
type PresetResult = { scores: DraftScores; message: string }
type CrowdSkip = 'tie' | 'hidden' | 'missing' | 'noScore' | 'unreachable' | 'aboveLimit'

function crowdScore(picks: VisiblePick[]): PickScore | 'tie' | null {
  const counts = new Map<string, { score: PickScore; count: number }>()
  for (const pick of picks) {
    if (pick.locked !== 1) continue
    const score = { home: pick.predicted_home_score, away: pick.predicted_away_score }
    const key = `${score.home}x${score.away}`
    const entry = counts.get(key)
    if (entry) entry.count++
    else counts.set(key, { score, count: 1 })
  }
  const [first, second] = [...counts.values()].sort((a, b) => b.count - a.count)
  if (!first) return null
  return first.count === second?.count ? 'tie' : first.score
}

function gamesLabel(count: number): string {
  return `${count} ${count === 1 ? 'jogo' : 'jogos'}`
}

function crowdResult(match: Match, picks: VisiblePick[]): PickScore | CrowdSkip {
  if (match.status === 'scheduled') return 'hidden'
  const score = crowdScore(picks.filter((pick) => pick.match_id === match.id))
  if (score === 'tie') return 'tie'
  if (!score) return 'missing'
  const actual = matchScore(match)
  if (!actual) return 'noScore'
  if (score.home < actual.home || score.away < actual.away) return 'unreachable'
  if (Math.max(score.home, score.away) > MAX_SIMULATED_GOALS) return 'aboveLimit'
  return score
}

function crowdMessage(applied: number, counts: Record<CrowdSkip, number>): string {
  const { tie, hidden, missing, noScore, unreachable, aboveLimit } = counts
  return [
    applied
      ? `${gamesLabel(applied)} com o placar mais palpitado do grupo.`
      : 'Nenhum jogo preenchido pela Galera.',
    tie
      ? `${gamesLabel(tie)} com empate na galera ${tie === 1 ? 'ficou como estava' : 'ficaram como estavam'}.`
      : '',
    hidden ? `${gamesLabel(hidden)} ainda não ${hidden === 1 ? 'começou' : 'começaram'}.` : '',
    missing ? `${gamesLabel(missing)} sem palpites liberados.` : '',
    aboveLimit
      ? `${gamesLabel(aboveLimit)} com placar mais palpitado acima do limite de ${MAX_SIMULATED_GOALS} gols por time.`
      : '',
    noScore ? `${gamesLabel(noScore)} ao vivo sem placar completo.` : '',
    unreachable
      ? `${gamesLabel(unreachable)} em que o palpite mais popular já ficou para trás.`
      : '',
  ]
    .filter(Boolean)
    .join(' ')
}

export function applyCrowdPreset(
  overrides: DraftScores,
  games: DraftMatch[],
  predictions: VisiblePick[],
): PresetResult {
  const scores = new Map(overrides)
  const counts = { tie: 0, hidden: 0, missing: 0, noScore: 0, unreachable: 0, aboveLimit: 0 }
  let applied = 0
  for (const game of games) {
    const { match } = game
    if (match.status === 'finished') continue
    const result = crowdResult(match, predictions)
    if (typeof result === 'string') {
      counts[result]++
    } else {
      setDraftScore(scores, game, result)
      applied++
    }
  }
  return { scores, message: crowdMessage(applied, counts) }
}

type TeamGoals = { games: number; scored: number; conceded: number }

function addResult(teams: Map<string, TeamGoals>, team: string, scored: number, conceded: number) {
  const totals = teams.get(team) ?? { games: 0, scored: 0, conceded: 0 }
  totals.games++
  totals.scored += scored
  totals.conceded += conceded
  teams.set(team, totals)
}

function teamGoals(matches: Match[]): Map<string, TeamGoals> {
  const teams = new Map<string, TeamGoals>()
  for (const match of matches) {
    if (match.status !== 'finished') continue
    const score = matchScore(match)
    if (!score) continue
    addResult(teams, match.home_team_id, score.home, score.away)
    addResult(teams, match.away_team_id, score.away, score.home)
  }
  return teams
}

function goalRate(
  attack: TeamGoals | undefined,
  defence: TeamGoals | undefined,
  venue: number,
): number {
  const scored = attack ? attack.scored / attack.games : AVERAGE_GOALS
  const conceded = defence ? defence.conceded / defence.games : AVERAGE_GOALS
  return (scored * conceded * venue) / AVERAGE_GOALS
}

function remainingShare(match: Match, now: number): number {
  if (match.status === 'scheduled') return 1
  const elapsed = Math.max(0, (now - Date.parse(match.start_time)) / 60_000)
  if (!Number.isFinite(elapsed)) return 0
  const interval = Math.min(HALFTIME_MINUTES, Math.max(0, elapsed - 45))
  return Math.max(0, MATCH_MINUTES - (elapsed - interval)) / MATCH_MINUTES
}

function poisson(mean: number, availableGoals: number, random: () => number): number {
  const limit = Math.exp(-mean)
  let product = 1
  for (let goals = 0; goals < availableGoals; goals++) {
    product *= random()
    if (product <= limit) return goals
  }
  return Math.max(0, availableGoals)
}

function randomScore(
  match: Match,
  floor: PickScore,
  teams: Map<string, TeamGoals>,
  now: number,
  random: () => number,
): PickScore {
  const home = teams.get(match.home_team_id)
  const away = teams.get(match.away_team_id)
  const remaining = remainingShare(match, now)
  return {
    home:
      floor.home +
      poisson(
        goalRate(home, away, HOME_ADVANTAGE) * remaining,
        MAX_SIMULATED_GOALS - floor.home,
        random,
      ),
    away:
      floor.away +
      poisson(
        goalRate(away, home, AWAY_FACTOR) * remaining,
        MAX_SIMULATED_GOALS - floor.away,
        random,
      ),
  }
}

export function applyRandomPreset(
  overrides: DraftScores,
  games: DraftMatch[],
  competitionMatches: Match[],
  now = Date.now(),
  random = Math.random,
): PresetResult {
  const teams = teamGoals(competitionMatches)
  const scores = new Map(overrides)
  let applied = 0
  let noScore = 0
  for (const game of games) {
    const { match } = game
    if (match.status === 'finished') continue
    const floor = match.status === 'scheduled' ? { home: 0, away: 0 } : matchScore(match)
    if (!floor) {
      noScore++
      continue
    }
    setDraftScore(scores, game, randomScore(match, floor, teams, now, random))
    applied++
  }
  const message = applied
    ? `${gamesLabel(applied)} com placar sorteado pela média de gols.`
    : 'Nenhum jogo pôde ser sorteado.'
  const skipped = noScore ? ` ${gamesLabel(noScore)} ao vivo sem placar completo.` : ''
  return { scores, message: message + skipped }
}
