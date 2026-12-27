import type { Match } from '../MatchCard/types'
import type { PredictionMap, PredictionUpdate } from '../../lib/predictionOptimistic'
import { plural } from '../../lib/replicateToGroups'
import { isRecord } from '../../lib/responseShape'

const LOCKED_PICK = 'Jogo já bloqueado. Palpite não salvo.'
const MISSING_PICK = 'Jogo não encontrado neste campeonato. Palpite não salvo.'
export const UNSAVED_PICK = 'Palpite não salvo. Tente novamente.'

type BulkSaveResponse = {
  conflicts?: string[]
  saved: string[]
  locked?: string[]
  not_found?: string[]
}

export function isBulkResponse(body: unknown): body is BulkSaveResponse {
  return isRecord(body) && Array.isArray(body.saved)
}

export function bulkRejectionMessage(sent: string[], data: BulkSaveResponse): string | null {
  const saved = new Set(data.saved)
  const rejected = sent.filter((id) => !saved.has(id))
  if (rejected.length === 0) return null
  if (data.conflicts?.length)
    return 'O jogo ou o palpite mudou. Recarregue a página para conferir os palpites não salvos.'
  const locked = rejected.filter((id) => data.locked?.includes(id)).length
  const notFound = rejected.filter((id) => data.not_found?.includes(id)).length
  const other = rejected.length - locked - notFound
  const accepted = sent.length - rejected.length
  return [
    accepted > 0 && plural(accepted, 'palpite salvo.', 'palpites salvos.'),
    locked > 0 &&
      plural(locked, 'jogo já bloqueado ficou de fora.', 'jogos já bloqueados ficaram de fora.'),
    notFound > 0 &&
      plural(
        notFound,
        'jogo não foi encontrado neste campeonato.',
        'jogos não foram encontrados neste campeonato.',
      ),
    other > 0 && plural(other, 'palpite não foi salvo.', 'palpites não foram salvos.'),
    locked + notFound > 0 ? 'Recarregue a página para atualizar os jogos.' : 'Tente novamente.',
  ]
    .filter(Boolean)
    .join(' ')
}

export function expected(roundMatches: Match[], predictions: PredictionMap, matchId: string) {
  const match = roundMatches.find((m) => m.id === matchId)
  if (!match) throw new Error('Jogo fora da rodada')
  const pick = predictions.get(matchId)
  if (pick && pick.revision === undefined) return undefined
  return {
    home_team_id: match.home_team_id,
    away_team_id: match.away_team_id,
    revision: pick?.revision ?? 0,
  }
}

export function splitSaveResults(items: PredictionUpdate[], data: BulkSaveResponse) {
  const saved = new Set(data.saved)
  const locked = new Set(data.locked)
  const conflicts = new Set(data.conflicts)
  const missing = new Set(data.not_found)
  const accepted = items.filter((item) => saved.has(item.matchId))
  const left = items.filter((item) => !saved.has(item.matchId))
  const gone = left.filter(
    ({ matchId }) => locked.has(matchId) || missing.has(matchId) || conflicts.has(matchId),
  )
  const errorFor = (id: string) => ({
    message: conflicts.has(id)
      ? 'Recarregue a página para conferir o jogo e o palpite.'
      : locked.has(id)
        ? LOCKED_PICK
        : MISSING_PICK,
    announce: false,
  })
  const failed = left.filter((item) => !gone.includes(item))
  return { accepted, gone, failed, errorFor }
}
