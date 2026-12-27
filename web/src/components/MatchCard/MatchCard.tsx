import { useState } from 'react'
import { formatMatchTime } from '../../lib/matchTime'
import { isResultOverdue } from '../../lib/resultOverdue'
import { pickPoints, pointsLabel } from '../../lib/roundSummary'
import TieInfo from './TieInfo'
import type { DoubleMatchCardState } from '../../lib/doubleMatch'
import CheckIcon from '../CheckIcon'
import InfoHint from '../InfoHint/InfoHint'
import PenaltyBadge, { BallIcon } from '../PenaltyBadge'
import TeamCrest from '../TeamCrest'
import MatchTeamsRow from './MatchTeamsRow'
import styles from './MatchCard.module.css'
import { PREDICTION_STATUS_LABEL, type PredictionStatus } from './predictionStatus'
import { useMatchCard, type UseMatchCardProps } from './useMatchCard'
import {
  outcomeOf,
  teamShortName,
  type Match,
  type Prediction,
  OUTCOMES,
  type Outcome,
} from './types'

interface MatchCardProps extends UseMatchCardProps {
  leg1Match?: Match
  leg2Match?: Match
  doubleMatch?: DoubleMatchCardState
}

const STATUS_CLASS: Record<PredictionStatus, string> = {
  empty: styles.statusEmpty,
  saved: styles.statusSaved,
  dirty: styles.statusPending,
  penalty: styles.statusPending,
}

function stateLabel(
  locked: boolean,
  isFinished: boolean,
  status: PredictionStatus,
  resultPending: boolean,
) {
  if (resultPending) return 'resultado pendente'
  if (!locked) return PREDICTION_STATUS_LABEL[status]
  if (isFinished) return 'encerrado'
  return 'bloqueado'
}

export default function MatchCard(props: MatchCardProps) {
  const { match, outcomeOnly = false } = props
  const [shownDoubled, setShownDoubled] = useState(props.doubleMatch !== undefined)
  const [markEnters, setMarkEnters] = useState(false)

  const state = useMatchCard(props)
  const {
    locked,
    isPostponed,
    isFinished,
    hasPrediction,
    saving,
    justSaved,
    error,
    status,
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
  } = state

  const resultPending = isResultOverdue(match, props.now ?? Date.now())

  const penaltyInline = (
    <PenaltyPicker
      match={match}
      show={showPenaltyPicker}
      penaltyWinner={penaltyWinner}
      reopenPenalty={reopenPenalty}
      onReopen={() => setReopenPenalty(true)}
      onSelect={selectPenaltyWinner}
    />
  )

  const statusText =
    error && status === 'saved' ? null : <StatusText status={status} justSaved={justSaved} />
  const doubled = props.doubleMatch !== undefined
  if (doubled !== shownDoubled) {
    setShownDoubled(doubled)
    if (doubled) setMarkEnters(true)
  }
  const groupLabel = `${match.home_team_name} contra ${match.away_team_name}, ${stateLabel(locked, isFinished, status, resultPending)}${doubled ? ', jogo em dobro' : ''}`

  return (
    <div
      role="group"
      aria-label={groupLabel}
      aria-busy={saving}
      className={styles.card}
    >
      <MatchTeams
        match={match}
        when={
          <span className={styles.whenCell}>
            {props.doubleMatch && (
              <span
                className={`${styles.doubleMark} ${markEnters ? styles.doubleMarkEnter : ''}`}
                title={props.doubleMatch.locked ? 'Jogo em dobro, travado' : 'Jogo em dobro'}
              >
                ×2
              </span>
            )}
            <MatchWhen
              match={match}
              locked={locked}
              isFinished={isFinished}
              isPostponed={isPostponed}
              resultPending={resultPending}
            />
          </span>
        }
      />
      {match.decides_on_penalties && (
        <div className={styles.knockoutHint}>
          <InfoHint
            label="fase eliminatória"
            text="O placar considera tempo regulamentar + prorrogação. Na volta, os pênaltis dependem do agregado dos seus dois palpites."
          />
        </div>
      )}
      <TieInfo
        match={match}
        leg1Match={props.leg1Match}
        leg2Match={props.leg2Match}
        home={home}
        away={away}
        leg1Prediction={props.leg1Prediction}
        locked={locked}
      />
      {locked ? (
        <LockedRow match={match}>
          <LockedPredictionView
            hasPrediction={hasPrediction}
            prediction={props.prediction}
            match={match}
            outcomeOnly={outcomeOnly}
            isFinished={isFinished}
          />
        </LockedRow>
      ) : outcomeOnly ? (
        <OutcomePickerView
          selectedOutcome={selectedOutcome}
          statusText={statusText}
          penaltyInline={penaltyInline}
          selectOutcome={selectOutcome}
        />
      ) : (
        <ScoreInputView
          home={home}
          away={away}
          match={match}
          statusText={statusText}
          penaltyInline={penaltyInline}
          updateHome={updateHome}
          updateAway={updateAway}
          handleScoreInput={handleScoreInput}
        />
      )}
      {!locked && (
        <PickedTeamLine
          label="classificado"
          match={match}
          side={props.prediction?.predicted_classified}
        />
      )}
      {outcomeOnly && !locked && props.leg1Pending && (
        <p className={styles.note}>A ida e a volta são salvas juntas, pelo botão no fim da tela.</p>
      )}
      <ReviewNotice card={props} state={state} />
      {error && (
        <p role={error.announce ? 'alert' : undefined} className={styles.errorMsg}>
          {error.message}
        </p>
      )}
    </div>
  )
}

function ReviewNotice({ card, state }: { card: MatchCardProps; state: ReturnType<typeof useMatchCard> }) {
  const { locked, status, home, away, penaltyWinner } = state
  if (locked || card.prediction?.needs_review !== 1) return null
  const confirm = status === 'saved' && card.onSave && !card.leg1Pending
    ? () => card.onSave?.(card.match.id, Number(home), Number(away), penaltyWinner)
    : undefined
  return (
    <div className={styles.note}>
      Um time mudou. Seu palpite continua valendo. Confira antes do início do jogo.
      {confirm && (
        <button type="button" className={styles.confirmReview} onClick={confirm}>
          Confirmar palpite
        </button>
      )}
    </div>
  )
}

function StatusText({ status, justSaved }: { status: PredictionStatus; justSaved: boolean }) {
  return (
    <span className={`${styles.status} ${STATUS_CLASS[status]}`}>
      {status === 'saved' && <CheckIcon justSaved={justSaved} />}
      {PREDICTION_STATUS_LABEL[status]}
    </span>
  )
}

function MatchWhen({
  match,
  locked,
  isFinished,
  isPostponed,
  resultPending,
}: {
  match: Match
  locked: boolean
  isFinished: boolean
  isPostponed: boolean
  resultPending: boolean
}) {
  if (isFinished) return <span className={styles.when}>encerrado</span>
  if (isPostponed) return <span className={`${styles.when} ${styles.whenWarning}`}>adiado</span>
  if (resultPending) {
    return (
      <span
        className={`${styles.when} ${styles.whenWarning}`}
        title="Placar ainda não confirmado pelo provedor"
      >
        resultado pendente
      </span>
    )
  }
  if (match.status === 'live') return <span className={styles.when}>ao vivo</span>
  if (locked) return <span className={styles.when}>bloqueado</span>
  return <span className={styles.when}>{formatMatchTime(match.start_time)}</span>
}

function PickedTeamLine({
  label,
  match,
  side,
}: {
  label: string
  match: Match
  side: 'home' | 'away' | null | undefined
}) {
  const team = teamShortName(match, side)
  if (team === null) return null
  return (
    <span className={styles.lockedPenalty}>
      {label}: {team}
    </span>
  )
}

function PenaltyPicker({
  match,
  show,
  penaltyWinner,
  reopenPenalty,
  onReopen,
  onSelect,
}: {
  match: Match
  show: boolean
  penaltyWinner: 'home' | 'away' | null
  reopenPenalty: boolean
  onReopen: () => void
  onSelect: (winner: 'home' | 'away') => void
}) {
  if (!show) return null

  const winnerShortName = teamShortName(match, penaltyWinner)
  if (winnerShortName !== null && !reopenPenalty) {
    return (
      <PenaltyBadge
        team={winnerShortName}
        tooltip="Vencedor nos pênaltis. Toque para trocar"
        variant="accent"
        onActivate={onReopen}
        className={styles.penaltyChipSlot}
      />
    )
  } else {
    return (
      <div className={styles.penaltyInline} role="radiogroup" aria-label="Quem vence nos pênaltis?">
        <BallIcon className={styles.penaltyBall} />
        {(['home', 'away'] as const).map((side) => (
          <button
            key={side}
            type="button"
            role="radio"
            className={`${styles.penaltyBtn} ${penaltyWinner === side ? styles.penaltyBtnActive : ''}`}
            onClick={() => onSelect(side)}
            aria-checked={penaltyWinner === side}
          >
            {teamShortName(match, side)}
          </button>
        ))}
      </div>
    )
  }
}

function MatchTeams({ match, when }: { match: Match; when: React.ReactNode }) {
  return (
    <MatchTeamsRow
      home={
        <>
          <TeamCrest src={match.home_team_logo} shortName={match.home_team_short_name} />
          <span className={styles.teamName} title={match.home_team_name}>
            {match.home_team_name}
          </span>
        </>
      }
      when={when}
      away={
        <>
          <span className={styles.teamName} title={match.away_team_name}>
            {match.away_team_name}
          </span>
          <TeamCrest src={match.away_team_logo} shortName={match.away_team_short_name} />
        </>
      }
    />
  )
}

function LockedRow({ match, children }: { match: Match; children: React.ReactNode }) {
  return (
    <div className={styles.lockedRow}>
      <FinalScore team={match.home_team_name} goals={match.home_score} />
      <div className={styles.lockedCenter}>
        {children}
        {match.penalty_winner && (
          <span className={styles.note}>
            ({match.home_penalty_goals}-{match.away_penalty_goals} pênaltis)
          </span>
        )}
      </div>
      <FinalScore team={match.away_team_name} goals={match.away_score} />
    </div>
  )
}

function FinalScore({ team, goals }: { team: string; goals: number | null }) {
  return (
    <span className={styles.finalScore}>
      <span className="sr-only">Gols do {team}: </span>
      {goals ?? '–'}
    </span>
  )
}

function LockedPredictionView({
  hasPrediction,
  prediction,
  match,
  outcomeOnly,
  isFinished,
}: {
  hasPrediction: boolean
  prediction: Prediction | undefined
  match: Match
  outcomeOnly: boolean
  isFinished: boolean
}) {
  if (!hasPrediction || !prediction) {
    return <p className={styles.noPrediction}>fechado, sem palpite</p>
  }

  const total = pickPoints(prediction)

  return (
    <div className={styles.lockedPrediction}>
      <span className={styles.lockedLabel}>seu palpite</span>
      {outcomeOnly ? (
        <span className={styles.lockedScores}>
          <span className={styles.lockedScore}>
            {
              OUTCOMES[outcomeOf(prediction.predicted_home_score, prediction.predicted_away_score)]
                .label
            }
          </span>
        </span>
      ) : (
        <span className={styles.lockedScores}>
          <span className={styles.lockedScore}>{prediction.predicted_home_score}</span>
          <span className={styles.lockedSep}>×</span>
          <span className={styles.lockedScore}>{prediction.predicted_away_score}</span>
        </span>
      )}
      <PickedTeamLine label="classificado" match={match} side={prediction.predicted_classified} />
      <PickedTeamLine label="pênalti" match={match} side={prediction.predicted_penalty_winner} />
      {isFinished && (
        <span className={`${styles.points} ${total > 0 ? styles.pointsGreen : styles.pointsZero}`}>
          {pointsLabel(total)}
          {(prediction.classified_points ?? 0) > 0 && (
            <span className={styles.penaltyBonus}>
              {' '}
              (+{prediction.classified_points} classificado)
            </span>
          )}
          {(prediction.penalty_points ?? 0) > 0 && (
            <span className={styles.penaltyBonus}> (+{prediction.penalty_points} pênalti)</span>
          )}
          {prediction.multiplier === 2 && <span className={styles.penaltyBonus}> (×2 em dobro)</span>}
        </span>
      )}
    </div>
  )
}

function OutcomePickerView({
  selectedOutcome,
  statusText,
  penaltyInline,
  selectOutcome,
}: {
  selectedOutcome: Outcome | null
  statusText: React.ReactNode
  penaltyInline: React.ReactNode
  selectOutcome: (outcome: Outcome) => void
}) {
  return (
    <div className={styles.outcomeRow}>
      <div className={styles.outcomeButtons} role="radiogroup" aria-label="Resultado">
        {(['home', 'draw', 'away'] as const).map((outcome) => (
          <button
            key={outcome}
            type="button"
            role="radio"
            className={`${styles.outcomeBtn} ${selectedOutcome === outcome ? styles.outcomeBtnActive : ''}`}
            onClick={() => selectOutcome(outcome)}
            aria-checked={selectedOutcome === outcome}
          >
            {OUTCOMES[outcome].label}
          </button>
        ))}
      </div>
      {penaltyInline}
      {statusText}
    </div>
  )
}

function ScoreStepper({
  side,
  matchId,
  teamName,
  value,
  onUpdate,
  onScoreInput,
}: {
  side: 'home' | 'away'
  matchId: string
  teamName: string
  value: string
  onUpdate: (v: string) => void
  onScoreInput: (value: string, update: (v: string) => void) => void
}) {
  const inputId = `${side}-score-${matchId}`
  const step = (delta: -1 | 1) => {
    const current = value === '' ? 0 : Number(value)
    onUpdate(String(Math.max(0, Math.min(99, current + delta))))
  }

  return (
    <div className={styles.stepper}>
      <button
        className={styles.stepBtn}
        onClick={() => step(-1)}
        type="button"
        tabIndex={-1}
        aria-label={`Diminuir placar ${teamName}`}
      >
        −
      </button>
      <input
        className={styles.scoreInput}
        type="number"
        inputMode="numeric"
        pattern="[0-9]*"
        id={inputId}
        name={inputId}
        min={0}
        max={99}
        placeholder="–"
        value={value}
        onChange={(e) => onScoreInput(e.target.value, onUpdate)}
        aria-label={`Placar ${teamName}`}
      />
      <button
        className={styles.stepBtn}
        onClick={() => step(1)}
        type="button"
        tabIndex={-1}
        aria-label={`Aumentar placar ${teamName}`}
      >
        +
      </button>
    </div>
  )
}

function ScoreInputView({
  home,
  away,
  match,
  statusText,
  penaltyInline,
  updateHome,
  updateAway,
  handleScoreInput,
}: {
  home: string
  away: string
  match: Match
  statusText: React.ReactNode
  penaltyInline: React.ReactNode
  updateHome: (v: string) => void
  updateAway: (v: string) => void
  handleScoreInput: (value: string, update: (v: string) => void) => void
}) {
  return (
    <>
      <div className={styles.inputRow}>
        <ScoreStepper
          side="home"
          matchId={match.id}
          teamName={match.home_team_name}
          value={home}
          onUpdate={updateHome}
          onScoreInput={handleScoreInput}
        />
        {statusText}
        <ScoreStepper
          side="away"
          matchId={match.id}
          teamName={match.away_team_name}
          value={away}
          onUpdate={updateAway}
          onScoreInput={handleScoreInput}
        />
      </div>
      {penaltyInline}
    </>
  )
}
