import { formatPoints } from '../../lib/formatPoints'
import { trackEvent } from '../../analytics/ga'
import { roundReminder, type GroupMember } from '../../lib/groupReminder'
import { groupConsecutiveBy } from '../../lib/groupConsecutiveBy'
import { formatDayHeading, formatMatchTime, matchDayKey } from '../../lib/matchTime'
import { pickPoints } from '../../lib/roundSummary'
import Button from '../Button'
import ErrorState from '../ErrorState'
import { isResultOverdue } from '../../lib/resultOverdue'
import { teamShortName, type Match } from '../MatchCard/types'
import PenaltyBadge from '../PenaltyBadge'
import RoundHeader from '../RoundHeader/RoundHeader'
import GroupPicksSkeleton, { RememberPicksShape } from './GroupPicksSkeleton'
import { PickRowShell, PicksCardShell } from './PicksCardShell'
import TeamCrest from '../TeamCrest'
import { MatchPickers, RoundReminderSummary } from './GroupPicksPresence'
import shared from '../tab-shared.module.css'
import styles from './GroupPicksTab.module.css'
import {
  groupPredictionsByMatch,
  isMatchOpenForPicks,
  pickersOfMatch,
  serverConfirmsLock,
  useGroupPicksTab,
  type GroupPicksResponse,
  type MemberPrediction,
} from './useGroupPicksTab'

interface GroupPicksTabProps {
  groupId: string
  competitionId: string
  groupName?: string
  predictionsVisibility?: string
}

const POSTPONED_DAY = 'adiado'

function matchesByDay(ms: Match[]): [string, Match[]][] {
  const byDate = [...ms].sort(
    (a, b) =>
      Number(Boolean(a.postponed)) - Number(Boolean(b.postponed)) ||
      a.start_time.localeCompare(b.start_time),
  )
  return groupConsecutiveBy(byDate, (m) =>
    m.postponed ? POSTPONED_DAY : matchDayKey(m.start_time),
  )
}

interface PickRow {
  user_id: string
  user_display: string
  pick: MemberPrediction | null
}

function buildPickRows(
  memberPicks: MemberPrediction[],
  members: GroupMember[],
  showRoster: boolean,
): PickRow[] {
  if (!showRoster) {
    return memberPicks.map((p) => ({ user_id: p.user_id, user_display: p.user_display, pick: p }))
  }
  const byUser = new Map(memberPicks.map((p) => [p.user_id, p]))
  const rows: PickRow[] = members.map((m) => {
    const pick = byUser.get(m.user_id) ?? null
    return { user_id: m.user_id, user_display: pick?.user_display ?? m.display, pick }
  })
  const rostered = new Set(members.map((m) => m.user_id))
  for (const p of memberPicks) {
    if (!rostered.has(p.user_id)) {
      rows.push({ user_id: p.user_id, user_display: p.user_display, pick: p })
    }
  }
  return rows
}

function MatchPicksCard({
  match,
  memberPicks,
  members,
  selfUserId,
  hidden,
  open,
  pickers,
  now,
}: {
  match: Match
  memberPicks: MemberPrediction[]
  members: GroupMember[]
  selfUserId: string
  hidden: boolean
  open: boolean
  pickers: GroupMember[] | null
  now: number
}) {
  const isFinished = match.status === 'finished'
  const serverLocked = serverConfirmsLock(match, memberPicks)
  const rows = buildPickRows(memberPicks, members, serverLocked || !hidden)
  const resultPending = isResultOverdue(match, now)

  return (
    <PicksCardShell
      home={
        <>
          <TeamCrest src={match.home_team_logo} shortName={match.home_team_short_name} size="sm" />
          {match.home_team_short_name}
        </>
      }
      middle={
        isFinished ? (
          <span className={styles.finalScore}>
            {match.home_score ?? '–'} × {match.away_score ?? '–'}
          </span>
        ) : (
          <span className={styles.vs}>×</span>
        )
      }
      away={
        <>
          {match.away_team_short_name}
          <TeamCrest src={match.away_team_logo} shortName={match.away_team_short_name} size="sm" />
        </>
      }
    >
      {open && !match.postponed && (
        <p className={styles.matchTime}>{formatMatchTime(match.start_time)}</p>
      )}
      {resultPending && (
        <p className={styles.resultPending} title="Placar ainda não confirmado pelo provedor">
          resultado pendente
        </p>
      )}
      {open && pickers && (
        <MatchPickers
          pickers={pickers}
          memberCount={members.length}
          selfUserId={selfUserId}
          showInitials={hidden}
        />
      )}

      {rows.length > 0 ? (
        <ul className={styles.pickList}>
          {rows.map(({ user_id, user_display, pick: p }) => {
            const isSelf = user_id === selfUserId
            const total = p ? pickPoints(p) : 0
            return (
              <PickRowShell key={user_id} self={isSelf}>
                <span className={styles.pickName}>
                  <span className={styles.pickNameText} title={user_display}>
                    {user_display}
                  </span>
                  {isSelf && <span className={styles.youTag}> (você)</span>}
                </span>
                {p ? (
                  <PickScore match={match} pick={p} />
                ) : (
                  <span className={styles.noPick}>sem palpite</span>
                )}
                {isFinished && (
                  <span
                    className={`${styles.pickPoints} ${total > 0 ? styles.pointsGreen : styles.pointsZero}`}
                  >
                    {formatPoints(total)} {total === 1 ? 'pt' : 'pts'}
                  </span>
                )}
              </PickRowShell>
            )
          })}
        </ul>
      ) : (
        !open && (
          <p className={styles.hidden}>
            Os palpites dos outros membros aparecem quando o jogo começar.
          </p>
        )
      )}
    </PicksCardShell>
  )
}

function PickScore({ match, pick: p }: { match: Match; pick: MemberPrediction }) {
  const penaltyTeam = teamShortName(match, p.predicted_penalty_winner)
  const classifiedTeam = teamShortName(match, p.predicted_classified)
  const showPenaltyPick = Boolean(match.decides_on_penalties) && penaltyTeam !== null
  return (
    <span className={styles.pickScore}>
      {p.predicted_home_score} × {p.predicted_away_score}
      {classifiedTeam !== null && <span> classificado: {classifiedTeam}</span>}
      {showPenaltyPick && (
        <PenaltyBadge team={penaltyTeam} tooltip="Vencedor previsto nos pênaltis" />
      )}
    </span>
  )
}

function GroupPicksError({
  message,
  onRetry,
  retrying,
}: {
  message: string
  onRetry: () => void
  retrying: boolean
}) {
  return (
    <ErrorState className={styles.errorNotice}>
      <p className={styles.errorText}>{message}</p>
      <Button variant="secondary" size="sm" onClick={onRetry} disabled={retrying}>
        Tentar novamente
      </Button>
    </ErrorState>
  )
}

function GroupPicksContent({
  groupId,
  groupName,
  predictionsVisibility,
  picks,
  roundMatches,
  selectedRound,
  labelFor,
  now,
  roundHeader,
}: {
  groupId: string
  groupName: string
  predictionsVisibility: string
  picks: GroupPicksResponse
  roundMatches: Match[]
  selectedRound: string
  labelFor: (round: string) => string
  now: number
  roundHeader: React.ReactNode
}) {
  const picksByMatch = groupPredictionsByMatch(picks.predictions)
  const members = picks.members ?? []
  const openPickers = picks.open_pickers
  const hidden = predictionsVisibility === 'hidden'
  const openMatches = roundMatches.filter((match) =>
    isMatchOpenForPicks(match, picksByMatch.get(match.id) ?? [], now),
  )
  const reminder = openPickers ? roundReminder(openMatches, members, openPickers) : null
  const showHiddenNotice = hidden && openMatches.length > 0

  return (
    <div className={styles.root}>
      <RememberPicksShape
        groupId={groupId}
        matches={roundMatches.length}
        reminder={reminder}
        selfUserId={picks.self_user_id}
        notice={showHiddenNotice}
      />
      {roundHeader}

      {(reminder || showHiddenNotice) && (
        <section className={styles.roundSummary} aria-label="Palpites da rodada">
          {reminder && (
            <RoundReminderSummary
              reminder={reminder}
              selfUserId={picks.self_user_id}
              groupId={groupId}
              groupName={groupName}
              round={selectedRound}
              roundLabel={labelFor(selectedRound)}
            />
          )}
          {showHiddenNotice && (
            <p className={styles.hidden}>
              Os palpites dos outros membros aparecem quando o jogo começar.
            </p>
          )}
        </section>
      )}

      <div className={styles.matchList}>
        {matchesByDay(roundMatches).map(([day, dayMatches]) => (
          <section key={dayMatches[0].id} className={styles.day}>
            <h3 className={styles.dayHeader}>
              {day === POSTPONED_DAY
                ? 'Data a definir'
                : formatDayHeading(dayMatches[0].start_time, now)}
            </h3>
            <div className={styles.dayBlock}>
              {dayMatches.map((match) => {
                const memberPicks = picksByMatch.get(match.id) ?? []
                const open = isMatchOpenForPicks(match, memberPicks, now)
                return (
                  <MatchPicksCard
                    key={match.id}
                    match={match}
                    memberPicks={memberPicks}
                    members={members}
                    selfUserId={picks.self_user_id}
                    hidden={hidden}
                    open={open}
                    pickers={pickersOfMatch(match, openPickers, members, open)}
                    now={now}
                  />
                )
              })}
            </div>
          </section>
        ))}
      </div>
    </div>
  )
}

export default function GroupPicksTab({
  groupId,
  competitionId,
  groupName = '',
  predictionsVisibility = 'hidden',
}: GroupPicksTabProps) {
  const {
    picks,
    loading,
    roundLoading,
    error,
    matchesError,
    retry,
    retrying,
    matches,
    now,
    roundKeys,
    safeIndex,
    selectedRound,
    roundMatches,
    labelFor,
    knockoutRounds,
    prev,
    next,
    setRoundIndex,
  } = useGroupPicksTab(groupId, competitionId, predictionsVisibility)

  if (loading) return <GroupPicksSkeleton groupId={groupId} />
  if (matchesError || (error && matches.length === 0)) {
    return (
      <GroupPicksError
        message={error ?? 'Erro ao carregar palpites do grupo'}
        onRetry={retry}
        retrying={retrying}
      />
    )
  }
  if (matches.length === 0) {
    return <p className={styles.empty}>Nenhum jogo encontrado para esta competição.</p>
  }

  const roundHeader = (
    <RoundHeader
      id="picks-round-select"
      className={shared.compactNav}
      safeIndex={safeIndex}
      selectedRound={selectedRound}
      roundKeys={roundKeys}
      labelFor={labelFor}
      knockoutRounds={knockoutRounds}
      onPrev={prev}
      onNext={next}
      onSelect={(round) => {
        trackEvent('change_group_picks_rodada', { round })
        setRoundIndex(roundKeys.indexOf(round))
      }}
    />
  )

  if (roundLoading || error || !picks) {
    return (
      <div className={styles.root}>
        {roundHeader}
        {roundLoading ? (
          <GroupPicksSkeleton groupId={groupId} showRoundNav={false} />
        ) : (
          <GroupPicksError
            message={error ?? 'Erro ao carregar palpites do grupo'}
            onRetry={retry}
            retrying={retrying}
          />
        )}
      </div>
    )
  }

  return (
    <GroupPicksContent
      groupId={groupId}
      groupName={groupName}
      predictionsVisibility={predictionsVisibility}
      picks={picks}
      roundMatches={roundMatches}
      selectedRound={selectedRound}
      labelFor={labelFor}
      now={now}
      roundHeader={roundHeader}
    />
  )
}
