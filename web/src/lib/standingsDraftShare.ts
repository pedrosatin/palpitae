import type { CompetitionType } from './standings'
import { MAX_SIMULATED_GOALS, type DraftMatch, type DraftScores } from './standingsDraft'
import type { PickScore } from './standingsSimulation'

const VERSION = '1'
const VALID_ENTRY = /^([\w-]+):(\d{1,2}):(\d{1,2})$/
const MAX_ENCODED_LENGTH = 4000

export interface DraftShareContext {
  competitionId: string
  competitionType?: CompetitionType | null
  competitionCode?: string | null
  groupId?: string
  groupName?: string
}

function checksum(value: string): string {
  let hash = 2166136261
  for (const char of value) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619)
  return (hash >>> 0).toString(36)
}

function projectedScores(games: DraftMatch[]): string {
  return games
    .flatMap(({ match, score }) =>
      match.status !== 'finished' && score ? [`${match.id}:${score.home}:${score.away}`] : [],
    )
    .join(',')
}

export function standingsDraftShareUrl(
  origin: string,
  context: DraftShareContext,
  round: string,
  games: DraftMatch[],
): string {
  const url = new URL(`/simulacao/${encodeURIComponent(context.competitionId)}`, origin)
  const scores = projectedScores(games)
  const params = new URLSearchParams({ r: round, s: `${VERSION}.${checksum(scores)}.${scores}` })
  if (context.groupId) params.set('g', context.groupId)
  if (context.competitionCode) params.set('c', context.competitionCode)
  if (context.competitionType) params.set('t', context.competitionType)
  url.hash = params.toString()
  return url.href
}

function decodeScores(value: string | null): DraftScores | null {
  if (value !== null && value.length > MAX_ENCODED_LENGTH) return null
  const [version, check, encoded, extra] = (value ?? '').split('.')
  if (version !== VERSION || encoded === undefined || extra !== undefined) return null
  if (check !== checksum(encoded)) return null

  const scores = new Map<string, PickScore>()
  if (encoded === '') return scores
  for (const entry of encoded.split(',')) {
    const parsed = VALID_ENTRY.exec(entry)
    if (!parsed) return null
    const [, id, home, away] = parsed
    if (scores.has(id)) return null
    const score = { home: Number(home), away: Number(away) }
    if (Math.max(score.home, score.away) > MAX_SIMULATED_GOALS) return null
    scores.set(id, score)
  }
  return scores
}

export function readStandingsDraftShare(hash: string) {
  const params = new URLSearchParams(hash.slice(1))
  const type = params.get('t')
  return {
    scores: decodeScores(params.get('s')),
    round: params.get('r'),
    groupId: params.get('g') ?? undefined,
    competitionCode: params.get('c'),
    competitionType: type === 'league' || type === 'cup' ? type : null,
  } as const
}
