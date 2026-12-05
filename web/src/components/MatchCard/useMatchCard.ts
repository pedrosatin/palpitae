import { useEffect, useRef, useState } from 'react'
import { needsPenaltyPick } from '../../lib/predictedTie'
import { trackEvent } from '../../analytics/ga'
import { isMatchLocked } from '../../lib/predictionDrafts'
import {
  type Match,
  type Prediction,
  type SaveError,
  OUTCOMES,
  outcomeOf,
  type Outcome,
} from './types'
import { predictionStatus } from './predictionStatus'

export interface UseMatchCardProps {
  match: Match
  prediction: Prediction | undefined
  leg1Prediction?: Prediction
  leg1Pending?: boolean
  outcomeOnly?: boolean
  onSave?: (
    matchId: string,
    home: number,
    away: number,
    penaltyWinner: 'home' | 'away' | null,
  ) => void
  onDraftChange?: (matchId: string, home: string, away: string) => void
  onPenaltyDraftChange?: (matchId: string, winner: 'home' | 'away' | null) => void
  draft?: { home: string; away: string }
  penaltyDraft?: 'home' | 'away' | null
  hasDraft?: boolean
  saveError?: SaveError | null
  rollbackSeq?: number
  confirmedSeq?: number
  savePending?: boolean
  now?: number
}

type Fields = { home: string; away: string; penaltyWinner: 'home' | 'away' | null }

function useMatchStatus(match: Match, prediction: Prediction | undefined, now?: number) {
  const isPostponed = Boolean(match.postponed)
  const locked = isMatchLocked(match, prediction, now ?? Date.now())
  const isFinished = match.status === 'finished'
  const hasPrediction = prediction !== undefined

  return { isPostponed, locked, isFinished, hasPrediction }
}

function sameFields(a: Fields, b: Fields) {
  return a.home === b.home && a.away === b.away && a.penaltyWinner === b.penaltyWinner
}

function useMatchDraft(
  prediction: Prediction | undefined,
  draft?: { home: string; away: string },
  penaltyDraft?: 'home' | 'away' | null,
  hasDraft?: boolean,
  rollbackSeq = 0,
) {
  const [home, setHome] = useState<string>(
    draft?.home ?? (prediction !== undefined ? String(prediction.predicted_home_score) : ''),
  )
  const [away, setAway] = useState<string>(
    draft?.away ?? (prediction !== undefined ? String(prediction.predicted_away_score) : ''),
  )
  const [penaltyWinner, setPenaltyWinner] = useState<'home' | 'away' | null>(
    penaltyDraft !== undefined ? penaltyDraft : (prediction?.predicted_penalty_winner ?? null),
  )
  const [pendingOutcome, setPendingOutcome] = useState<'home' | 'draw' | 'away' | null>(() =>
    draft && draft.home !== '' && draft.away !== ''
      ? outcomeOf(Number(draft.home), Number(draft.away))
      : null,
  )
  const [reopenPenalty, setReopenPenalty] = useState(false)

  const persistedHome = prediction?.predicted_home_score
  const persistedAway = prediction?.predicted_away_score
  const persistedPenalty = prediction?.predicted_penalty_winner ?? null
  const persistedKey = `${persistedHome}:${persistedAway}:${persistedPenalty}`
  const persisted = {
    key: persistedKey,
    home: persistedHome !== undefined ? String(persistedHome) : '',
    away: persistedAway !== undefined ? String(persistedAway) : '',
    penaltyWinner: persistedPenalty,
  }
  const lastPersisted = useRef(persisted)
  const lastRollbackSeq = useRef(rollbackSeq)
  const [renderedRollbackSeq, setRenderedRollbackSeq] = useState(rollbackSeq)
  const activeDraft = hasDraft ?? (draft !== undefined || penaltyDraft !== undefined)
  const current = { home, away, penaltyWinner }

  function keepsEdits(previous: Fields) {
    return activeDraft || (hasDraft === undefined && !sameFields(current, previous))
  }

  function resetToPersisted() {
    setHome(persisted.home)
    setAway(persisted.away)
    setPenaltyWinner(persisted.penaltyWinner)
    setPendingOutcome(null)
  }

  if (renderedRollbackSeq !== rollbackSeq) {
    setRenderedRollbackSeq(rollbackSeq)
    if (!keepsEdits(lastPersisted.current)) resetToPersisted()
  }

  useEffect(() => {
    const rolledBack = lastRollbackSeq.current !== rollbackSeq
    lastRollbackSeq.current = rollbackSeq
    const prev = lastPersisted.current
    if (prev.key === persistedKey && !rolledBack) return
    lastPersisted.current = persisted
    if (keepsEdits(prev)) return
    resetToPersisted()
  }, [
    persistedKey,
    persistedHome,
    persistedAway,
    persistedPenalty,
    activeDraft,
    home,
    away,
    penaltyWinner,
    rollbackSeq,
  ])

  return {
    home,
    setHome,
    away,
    setAway,
    penaltyWinner,
    setPenaltyWinner,
    pendingOutcome,
    setPendingOutcome,
    reopenPenalty,
    setReopenPenalty,
  }
}

function useConfirmedNow(confirmedSeq: number) {
  const [seenSeq, setSeenSeq] = useState(confirmedSeq)
  return {
    justSaved: confirmedSeq !== seenSeq,
    forgetConfirmation: () => setSeenSeq(confirmedSeq),
  }
}

export function useMatchCard({
  match,
  prediction,
  leg1Prediction,
  leg1Pending = false,
  onSave,
  onDraftChange,
  onPenaltyDraftChange,
  draft,
  penaltyDraft,
  hasDraft,
  saveError,
  rollbackSeq = 0,
  confirmedSeq = 0,
  savePending = false,
  outcomeOnly = false,
  now,
}: UseMatchCardProps) {
  const { isPostponed, locked, isFinished, hasPrediction } = useMatchStatus(match, prediction, now)

  const {
    home,
    setHome,
    away,
    setAway,
    penaltyWinner,
    setPenaltyWinner,
    pendingOutcome,
    setPendingOutcome,
    reopenPenalty,
    setReopenPenalty,
  } = useMatchDraft(prediction, draft, penaltyDraft, hasDraft, rollbackSeq)
  const { justSaved, forgetConfirmation } = useConfirmedNow(confirmedSeq)

  const selectedOutcome: Outcome | null =
    pendingOutcome ??
    (prediction !== undefined
      ? outcomeOf(prediction.predicted_home_score, prediction.predicted_away_score)
      : null)

  const showPenaltyPicker =
    !locked &&
    home !== '' &&
    away !== '' &&
    needsPenaltyPick(match, Number(home), Number(away), leg1Prediction)

  const status = predictionStatus({ prediction, home, away, penaltyWinner, showPenaltyPicker })
  const displayStatus = savePending && status === 'saved' ? 'dirty' : status

  function selectOutcome(outcome: Outcome) {
    if (locked) return
    if (outcome === selectedOutcome && (savePending || status === 'saved')) return
    forgetConfirmation()
    trackEvent('click_matchcard_resultado', { match_id: match.id, outcome })
    const { home: h, away: a } = OUTCOMES[outcome]
    setHome(String(h))
    setAway(String(a))
    setPendingOutcome(outcome)
    onDraftChange?.(match.id, String(h), String(a))

    if (needsPenaltyPick(match, h, a, leg1Prediction)) return
    if (penaltyWinner !== null) {
      setPenaltyWinner(null)
      onPenaltyDraftChange?.(match.id, null)
    }
    if (!leg1Pending) onSave?.(match.id, h, a, null)
  }

  function selectPenaltyWinner(winner: 'home' | 'away') {
    if (locked) return
    forgetConfirmation()
    trackEvent('click_prediction_penalty_winner', {
      match_id: match.id,
      winner,
    })
    setPenaltyWinner(winner)
    setReopenPenalty(false)
    onPenaltyDraftChange?.(match.id, winner)
    if (outcomeOnly && !leg1Pending && home !== '' && away !== '') {
      onSave?.(match.id, Number(home), Number(away), winner)
    }
  }

  function clearPenaltyIfLeavingDraw(nextHome: string, nextAway: string) {
    const stillDraw =
      nextHome !== '' &&
      nextAway !== '' &&
      needsPenaltyPick(match, Number(nextHome), Number(nextAway), leg1Prediction)
    if (!stillDraw && penaltyWinner !== null) {
      setPenaltyWinner(null)
      setReopenPenalty(false)
      onPenaltyDraftChange?.(match.id, null)
    }
  }

  function updateHome(v: string) {
    forgetConfirmation()
    setHome(v)
    onDraftChange?.(match.id, v, away)
    clearPenaltyIfLeavingDraw(v, away)
  }

  function updateAway(v: string) {
    forgetConfirmation()
    setAway(v)
    onDraftChange?.(match.id, home, v)
    clearPenaltyIfLeavingDraw(home, v)
  }

  function handleScoreInput(value: string, update: (v: string) => void) {
    if (value === '' || /^\d{1,2}$/.test(value)) update(value)
  }

  return {
    locked,
    isPostponed,
    isFinished,
    hasPrediction,
    saving: savePending,
    justSaved,
    error: saveError ?? null,
    status: displayStatus,
    home,
    away,
    penaltyWinner,
    reopenPenalty,
    selectedOutcome,
    showPenaltyPicker,
    setReopenPenalty,
    selectOutcome,
    selectPenaltyWinner,
    updateHome,
    updateAway,
    handleScoreInput,
  }
}
