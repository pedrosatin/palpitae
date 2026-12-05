import { isMatchLocked, type RoundDraftPayload, type ScoreDraft } from '../../lib/predictionDrafts'
import { plural } from '../../lib/replicateToGroups'
import type { Match, Prediction, SaveError } from '../MatchCard/types'
import { leg1Context, typedStatus, type TypedDraft } from './matchDraft'

/** O que o botão único de salvar diz e se aceita toque. */
export type SaveBarState = { label: string; canSave: boolean; saving: boolean; done: boolean }

interface SaveBarInput {
  roundMatches: Match[]
  predictions: Map<string, Prediction>
  drafts: Map<string, ScoreDraft>
  typedDraft: (matchId: string) => TypedDraft
  savingAll: boolean
  sendable: RoundDraftPayload[]
  pending: ReadonlyMap<string, unknown>
  cardErrors: ReadonlyMap<string, SaveError>
  confirmed: ReadonlyMap<string, unknown>
  otherRoundsUnsaved: boolean
  now: number
}

const SAVING: SaveBarState = { label: 'Salvando...', canSave: false, saving: true, done: false }

function hasIncompletePick({
  roundMatches,
  predictions,
  drafts,
  typedDraft,
  sendable,
  now,
}: SaveBarInput) {
  const ready = new Set(sendable.map((pick) => pick.match_id))
  return roundMatches.some((match) => {
    const prediction = predictions.get(match.id)
    if (ready.has(match.id) || isMatchLocked(match, prediction, now)) return false
    const leg1 = leg1Context(match, predictions, roundMatches, drafts)
    const status = typedStatus(match, prediction, leg1.prediction, typedDraft(match.id))
    return status === 'dirty' || status === 'penalty'
  })
}

function savedSomething({ roundMatches, predictions, confirmed, now }: SaveBarInput) {
  return (
    roundMatches.some((match) => confirmed.has(match.id)) ||
    roundMatches.every((match) => {
      const prediction = predictions.get(match.id)
      return prediction !== undefined || isMatchLocked(match, prediction, now)
    })
  )
}

/**
 * "Tudo salvo" só aparece quando a rodada não tem envio em curso, palpite a
 * enviar, jogo pela metade nem erro na tela, e houve um envio confirmado nela ou
 * todo jogo aberto já tem palpite salvo.
 */
export function saveBarState(input: SaveBarInput): SaveBarState {
  const { roundMatches, savingAll, sendable, pending, cardErrors, otherRoundsUnsaved } = input
  if (savingAll) return SAVING
  if (sendable.length > 0) {
    return {
      label: `Salvar ${plural(sendable.length, 'palpite', 'palpites')}`,
      canSave: true,
      saving: false,
      done: false,
    }
  }
  if (roundMatches.some((match) => pending.has(match.id))) return SAVING
  const idle = { canSave: false, saving: false, done: false }
  if (hasIncompletePick(input)) return { label: 'Salvar palpites', ...idle }
  if (roundMatches.some((match) => cardErrors.has(match.id))) {
    return { label: 'Nada a salvar', ...idle }
  }
  if (!savedSomething(input)) return { label: 'Nenhum palpite novo', ...idle }
  const label = otherRoundsUnsaved ? 'Tudo salvo nesta rodada' : 'Tudo salvo'
  return { ...idle, label, done: true }
}
