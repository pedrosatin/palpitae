import { needsPenaltyPick } from '../../lib/predictedTie'
import type { PenaltyWinner, ScoreDraft } from '../../lib/predictionDrafts'
import { predictionStatus } from '../MatchCard/predictionStatus'
import type { Match, Prediction } from '../MatchCard/types'

/** Campos digitados num jogo sobre o palpite salvo atual, completos ou não. */
export type TypedDraft = { score?: ScoreDraft; penalty?: PenaltyWinner }

/**
 * Palpite da ida que a volta usa na tela. Rascunho completo da ida na mesma rodada
 * vale no lugar do salvo e deixa a volta esperando o envio conjunto.
 */
export function leg1Context(
  match: Match,
  predictions: Map<string, Prediction>,
  roundMatches: Match[],
  drafts: Map<string, ScoreDraft>,
) {
  const saved = match.leg1_match_id ? predictions.get(match.leg1_match_id) : undefined
  const draft =
    match.leg1_match_id && roundMatches.some((m) => m.id === match.leg1_match_id)
      ? drafts.get(match.leg1_match_id)
      : undefined
  const pending =
    draft &&
    draft.home !== '' &&
    draft.away !== '' &&
    (!saved ||
      Number(draft.home) !== saved.predicted_home_score ||
      Number(draft.away) !== saved.predicted_away_score)
  return {
    pending: Boolean(pending),
    prediction: pending
      ? {
          ...saved,
          id: '',
          match_id: match.leg1_match_id!,
          predicted_home_score: Number(draft.home),
          predicted_away_score: Number(draft.away),
          points_awarded: 0,
          locked: 0 as const,
          updated_at: '',
        }
      : saved,
  }
}

/** Estado escrito de um jogo aberto, pela mesma regra que a linha do jogo mostra. */
export function typedStatus(
  match: Match,
  prediction: Prediction | undefined,
  leg1Prediction: Prediction | undefined,
  { score, penalty }: TypedDraft,
) {
  const home = score?.home ?? (prediction ? String(prediction.predicted_home_score) : '')
  const away = score?.away ?? (prediction ? String(prediction.predicted_away_score) : '')
  const penaltyWinner =
    penalty !== undefined ? penalty : (prediction?.predicted_penalty_winner ?? null)
  const showPenaltyPicker =
    home !== '' &&
    away !== '' &&
    needsPenaltyPick(match, Number(home), Number(away), leg1Prediction)
  return predictionStatus({ prediction, home, away, penaltyWinner, showPenaltyPicker })
}
