import { useCallback, useRef } from 'react'
import { trackEvent } from '../../analytics/ga'
import { groupConsecutiveBy } from '../../lib/groupConsecutiveBy'
import { groupShareLink } from '../../lib/groupLink'
import { leftoverMatchesText, previousLeftoverRound } from '../../lib/rounds'
import Collapse from '../Collapse'
import ErrorState from '../ErrorState'
import MatchCard from '../MatchCard'
import type { Match } from '../MatchCard/types'
import RoundHeader from '../RoundHeader/RoundHeader'
import { leg1Context } from './matchDraft'
import PredictionsImportBar from './PredictionsImportBar'
import PredictionsSkeleton from './PredictionsSkeleton'
import RoundProgress from './RoundProgress'
import RoundSummary from './RoundSummary'
import SaveBar from './SaveBar'
import SavedPicksShare from './SavedPicksShare'
import PredictionsFeedback from '../PredictionsFeedback/PredictionsFeedback'
import { usePredictionsTab } from './usePredictionsTab'
import { useDoubleMatch } from './useDoubleMatch'
import DoubleMatchPicker from '../DoubleMatchPicker'
import { formatDayHeading, matchDayKey } from '../../lib/matchTime'
import { findLeg2 } from '../../lib/tieSummary'
import shared from '../tab-shared.module.css'
import styles from './PredictionsTab.module.css'

interface PredictionsTabProps {
  groupId: string
  groupName?: string
  competitionId: string
  userId?: string
  pointsExact?: number
  initialRound?: string | null
  onInitialRoundApplied?: () => void
  inviteCode?: string | null
  publicId?: string | null
  isOwner?: boolean
  memberCount?: number
  doubleMatchEnabled?: boolean
}

function groupedRoundMatches(ms: Match[]): [string | null, Match[]][] {
  return groupConsecutiveBy(ms, (m) => m.group_name ?? null)
}

const POSTPONED_DAY = 'adiado'

function matchesByDay(ms: Match[]): [string, Match[]][] {
  return groupConsecutiveBy(ms, (m) => (m.postponed ? POSTPONED_DAY : matchDayKey(m.start_time)))
}

export default function PredictionsTab({
  groupId,
  groupName,
  competitionId,
  userId,
  pointsExact = 3,
  initialRound,
  onInitialRoundApplied,
  inviteCode,
  publicId,
  isOwner = false,
  memberCount,
  doubleMatchEnabled = true,
}: PredictionsTabProps) {
  const {
    now,
    unsavedDrafts,
    unsavedRounds,
    matches,
    predictions,
    loading,
    error,
    roundKeys,
    safeIndex,
    selectedRound,
    roundMatches,
    labelFor,
    knockoutRounds,
    postponedByRound,
    rescheduledByRound,
    prev,
    next,
    setRoundIndex,
    savedAll,
    hasSavedPredictions,
    bulkError,
    saveState,
    handleSaveAll,
    showSaveBar,
    hasOpenMatch,
    importCompleted,
    importExpanded,
    setImportExpanded,
    otherGroups,
    listReady,
    importOptions,
    importPending,
    importSourceId,
    setImportSourceId,
    importing,
    importFeedback,
    importedFromName,
    handleImport,
    handleCardSave,
    pendingSaves,
    typedDraft,
    cardErrors,
    rollbackSeqs,
    confirmedSeqs,
    replicateTargets,
    replicateOverflow,
    replicateEnabled,
    replicating,
    replicateFeedback,
    handleReplicateToggle,
    canRetryReplicate,
    retryReplicate,
    handleDraftChange,
    handlePenaltyDraftChange,
  } = usePredictionsTab(
    groupId,
    competitionId,
    userId,
    initialRound,
    onInitialRoundApplied,
    pointsExact,
  )
  const doubleMatch = useDoubleMatch(groupId, roundMatches, now, doubleMatchEnabled)
  const leftoverRound = previousLeftoverRound(
    roundKeys,
    safeIndex,
    postponedByRound,
    rescheduledByRound,
  )
  const leftoverElsewhere = leftoverRound
    ? {
        round: leftoverRound,
        text: leftoverMatchesText(
          postponedByRound.get(leftoverRound) ?? 0,
          rescheduledByRound.get(leftoverRound) ?? 0,
        ),
      }
    : undefined

  const rootRef = useRef<HTMLDivElement>(null)
  const handleSaveBarHeight = useCallback((height: number) => {
    const root = rootRef.current
    if (!root) return
    if (height > 0) root.style.setProperty('--save-bar-height', `${Math.ceil(height)}px`)
    else root.style.removeProperty('--save-bar-height')
  }, [])

  if (loading) {
    return <PredictionsSkeleton groupId={groupId} userId={userId} />
  }

  if (error) {
    return <ErrorState message={error} />
  }

  if (matches.length === 0) {
    return <p className={styles.empty}>Nenhum jogo encontrado para esta competição.</p>
  }

  const renderMatch = (match: Match) => {
    const leg1 = leg1Context(match, predictions, roundMatches, unsavedDrafts.drafts)
    const typed = typedDraft(match.id)
    return (
      <MatchCard
        key={match.id}
        match={match}
        prediction={predictions.get(match.id)}
        draft={typed.score}
        penaltyDraft={typed.penalty}
        hasDraft={typed.score !== undefined || typed.penalty !== undefined}
        leg1Prediction={leg1.prediction}
        leg1Pending={leg1.pending}
        leg1Match={
          match.leg1_match_id ? matches.find((m) => m.id === match.leg1_match_id) : undefined
        }
        leg2Match={findLeg2(match, matches)}
        outcomeOnly={pointsExact === 0}
        onSave={handleCardSave}
        savePending={pendingSaves.has(match.id)}
        saveError={cardErrors.get(match.id)}
        rollbackSeq={rollbackSeqs.get(match.id)}
        confirmedSeq={confirmedSeqs.get(match.id)}
        onDraftChange={handleDraftChange}
        onPenaltyDraftChange={handlePenaltyDraftChange}
        now={now}
        doubleMatch={doubleMatch.cardState(match)}
      />
    )
  }

  return (
    <div ref={rootRef} className={`${styles.root} ${showSaveBar ? styles.rootWithSaveBar : ''}`}>
      <PredictionsImportBar
        {...{
          groupId,
          listReady,
          otherGroups,
          importOptions,
          importPending,
          importCompleted,
          importFeedback,
          importedFromName,
          importExpanded,
          importSourceId,
          setImportSourceId,
          importing,
          handleImport,
          setImportExpanded,
        }}
      />
      <div className={styles.roundHeading}>
        <RoundHeader
          id="predictions-round-select"
          className={`${styles.roundBar} ${shared.compactNav}`}
          roundKeys={roundKeys}
          safeIndex={safeIndex}
          selectedRound={selectedRound}
          labelFor={labelFor}
          knockoutRounds={knockoutRounds}
          onPrev={prev}
          onNext={next}
          postponedByRound={postponedByRound}
          rescheduledByRound={rescheduledByRound}
          unsavedRounds={unsavedRounds}
          onSelect={(round) => {
            trackEvent('change_predictions_rodada', { round })
            setRoundIndex(roundKeys.indexOf(round))
          }}
        />
        <RoundProgress roundMatches={roundMatches} predictions={predictions} now={now} />
      </div>

      <RoundSummary
        groupId={groupId}
        groupName={groupName}
        roundLabel={labelFor(selectedRound)}
        selectedRound={selectedRound}
        roundMatches={roundMatches}
        predictions={predictions}
        pointsExact={pointsExact}
        inviteCode={inviteCode}
        publicId={publicId}
        isOwner={isOwner}
        doubleMatchEnabled={doubleMatchEnabled}
      />

      {leftoverElsewhere && (
        <p className={styles.postponedHint}>
          <strong>{labelFor(leftoverElsewhere.round)}</strong> tem {leftoverElsewhere.text}. O
          palpite segue aberto.{' '}
          <button
            type="button"
            className={styles.postponedHintLink}
            onClick={() => {
              trackEvent('click_predictions_rodada_adiada', {
                round: leftoverElsewhere.round,
              })
              setRoundIndex(roundKeys.indexOf(leftoverElsewhere.round))
            }}
          >
            Ver rodada
          </button>
        </p>
      )}

      <div className={styles.rounds}>
        {groupedRoundMatches(roundMatches).map(([groupName, groupMatches]) => {
          const DayHeading = groupName ? 'h4' : 'h3'
          return (
            <div key={groupMatches[0].id} className={styles.matchGroup}>
              {groupName && <h3 className={styles.groupHeader}>Grupo {groupName}</h3>}
              {matchesByDay(groupMatches).map(([day, dayMatches]) => (
                <section key={dayMatches[0].id} className={styles.day}>
                  <DayHeading className={styles.dayHeader}>
                    {day === POSTPONED_DAY
                      ? 'Data a definir'
                      : formatDayHeading(dayMatches[0].start_time, now)}
                  </DayHeading>
                  <div className={styles.dayBlock}>{dayMatches.map(renderMatch)}</div>
                </section>
              ))}
            </div>
          )
        })}
      </div>

      {doubleMatch.ready && <DoubleMatchPicker state={doubleMatch.roundState} />}

      {hasSavedPredictions && <PredictionsFeedback />}

      <Collapse
        appear
        open={
          roundMatches.some((match) => confirmedSeqs.has(match.id)) &&
          saveState.done &&
          roundMatches.some((match) => predictions.has(match.id))
        }
      >
        <SavedPicksShare
          groupName={groupName}
          roundKey={selectedRound}
          roundLabel={labelFor(selectedRound)}
          matches={roundMatches}
          predictions={predictions}
          shareLink={groupShareLink({ isOwner, inviteCode, publicId })}
          soloInviteCode={isOwner && memberCount === 1 ? inviteCode : null}
        />
      </Collapse>

      {showSaveBar && (
        <SaveBar
          {...{
            replicating,
            replicateFeedback,
            canRetryReplicate,
            retryReplicate,
            replicateTargets,
            replicateOverflow,
            replicateEnabled,
            handleReplicateToggle,
            hasOpenMatch,
            bulkError,
            savedAll,
            saveState,
            handleSaveAll,
          }}
          roundKey={selectedRound}
          onHeightChange={handleSaveBarHeight}
        />
      )}
    </div>
  )
}
