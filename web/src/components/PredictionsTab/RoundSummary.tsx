import { useQuery } from '@tanstack/react-query'
import { useRoundStandings } from '../../hooks/useRoundStandings'
import { groupPredictionsQueryOptions } from '../../lib/groupPredictions'
import type { GroupMember } from '../../lib/groupReminder'
import {
  EXACT_MILESTONES,
  exactMilestoneHighlightText,
  type ExactMilestone,
} from '../../lib/exactMilestones'
import { unlikelyExactHighlightText } from '../../lib/unlikelyExact'
import { buildGroupLink } from '../../lib/groupLink'
import { buildInviteLink } from '../../lib/invite'
import {
  exactScorersText,
  highlightText,
  lanternText,
  STREAK_BADGE_MIN,
  streakLabel,
  STREAK_HELP,
  pointsLabel,
  postponedNotice,
  rankRound,
  roundExactScorers,
  roundLanterns,
  roundLeaders,
  roundScope,
  tallyRound,
  type GroupRoundPick,
} from '../../lib/roundSummary'
import Collapse from '../Collapse'
import type { Match, Prediction } from '../MatchCard/types'
import { RoundShareActions } from './RoundShareActions'
import { RoundSummaryStats } from './RoundSummaryStats'
import styles from './RoundSummary.module.css'

interface RoundSummaryProps {
  groupId: string
  groupName?: string
  roundLabel: string
  selectedRound?: string | null
  roundMatches: Match[]
  predictions: Map<string, Prediction>
  pointsExact: number
  inviteCode?: string | null
  publicId?: string | null
  isOwner?: boolean
}

function asExactMilestones(values: number[] | undefined): ExactMilestone[] {
  if (!values?.length) return []
  const allowed = new Set<number>(EXACT_MILESTONES)
  return values.filter((v): v is ExactMilestone => allowed.has(v))
}

function useGroupRoundData(groupId: string, enabled: boolean, finishedKey: string) {
  const query = useQuery({
    ...groupPredictionsQueryOptions<{
      self_user_id?: string
      members?: GroupMember[]
      predictions?: GroupRoundPick[]
    }>(groupId),
    enabled,
  })
  const body = query.data
  const pending = enabled && query.isPending
  if (
    !enabled ||
    !body?.self_user_id ||
    !Array.isArray(body.members) ||
    !Array.isArray(body.predictions)
  ) {
    return { data: null, pending }
  }
  return {
    data: {
      key: finishedKey,
      selfUserId: body.self_user_id,
      members: body.members,
      picks: body.predictions,
    },
    pending: false,
  }
}

function groupShareLink(input: {
  isOwner: boolean
  inviteCode?: string | null
  publicId?: string | null
}): string | null {
  if (input.isOwner && input.inviteCode) return buildInviteLink(input.inviteCode)
  if (input.publicId) return buildGroupLink(input.publicId)
  return null
}

interface RoundStandingRow {
  user_id: string
  exact_hits?: number
  exact_milestones_crossed?: number[]
  unlikely_exact?: boolean
}

function selfExactCrossing(input: {
  selfUserId: string | undefined
  referenceRound: string | null
  selectedRound: string | null | undefined
  standings: RoundStandingRow[]
}): {
  crossed: ExactMilestone[]
  exactHits: number
  unlikelyExact: boolean
} {
  if (
    !input.selfUserId ||
    input.referenceRound === null ||
    input.selectedRound !== input.referenceRound
  ) {
    return { crossed: [], exactHits: 0, unlikelyExact: false }
  }
  const row = input.standings.find((s) => s.user_id === input.selfUserId)
  const crossed = asExactMilestones(row?.exact_milestones_crossed)
  const exactHits = row?.exact_hits ?? crossed[crossed.length - 1] ?? 0
  return {
    crossed,
    exactHits,
    unlikelyExact: row?.unlikely_exact === true,
  }
}

function GroupLinesPlaceholder() {
  return (
    <>
      <p className={`${styles.line} ${styles.placement}`} aria-hidden="true">
        <span className={styles.placeholderText} />
      </p>
      <p className={styles.line} aria-hidden="true">
        <span className={`${styles.placeholderText} ${styles.placeholderTextLong}`} />
        <span className={`${styles.placeholderText} ${styles.placeholderTextWrap}`} />
      </p>
    </>
  )
}

function ShareActionsPlaceholder() {
  return (
    <div className={styles.actions} aria-hidden="true">
      <span className={styles.placeholderButton} />
    </div>
  )
}

/**
 * Resumo da rodada encerrada, no topo da aba Palpitar. Só aparece com todos os jogos
 * encerrados, ou encerrados e adiados (resumo parcial). Os números do próprio usuário
 * saem dos palpites já carregados. A colocação, o destaque e o cartão esperam os
 * palpites do grupo. O marco só destaca quando a rodada selecionada é a referência
 * e a API reporta cruzamento.
 */
export default function RoundSummary({
  groupId,
  groupName,
  roundLabel,
  selectedRound,
  roundMatches,
  predictions,
  pointsExact,
  inviteCode,
  publicId,
  isOwner = false,
}: RoundSummaryProps) {
  const scope = roundScope(roundMatches)
  const finishedKey = scope ? scope.finished.map((m) => m.id).join(',') : ''
  const { data: groupData, pending: groupPending } = useGroupRoundData(
    groupId,
    scope !== null,
    finishedKey,
  )
  const {
    round: referenceRound,
    standings: roundStandings,
    loading: standingsPending,
  } = useRoundStandings(groupId, scope !== null)

  const matchesRound = roundMatches[0]?.round ?? ''
  if (roundMatches.length === 0) return null
  if (!scope) {
    return (
      <Collapse key={matchesRound} open={false}>
        {null}
      </Collapse>
    )
  }

  const own = tallyRound(scope.finished, [...predictions.values()], pointsExact)
  const standings = groupData
    ? rankRound(
        scope.finished,
        groupData.picks,
        groupData.members,
        groupData.selfUserId,
        pointsExact,
      )
    : null
  const self = standings?.find((s) => s.isYou)
  const highlight = standings ? highlightText(roundLeaders(standings)) : null
  const lantern = standings ? lanternText(roundLanterns(standings)) : null
  const exacts = standings ? exactScorersText(roundExactScorers(standings)) : null
  const notice = postponedNotice(scope.postponed)
  const { crossed, exactHits, unlikelyExact } = selfExactCrossing({
    selfUserId: groupData?.selfUserId,
    referenceRound,
    selectedRound,
    standings: roundStandings,
  })
  const rawStreak =
    referenceRound !== null && selectedRound === referenceRound
      ? roundStandings.find((s) => s.user_id === groupData?.selfUserId)?.streak
      : undefined
  const streak =
    rawStreak !== undefined && rawStreak >= STREAK_BADGE_MIN ? rawStreak : undefined
  const milestoneHighlight = exactMilestoneHighlightText(crossed)
  const unlikelyHighlight = unlikelyExactHighlightText(unlikelyExact)
  const shareLink = groupShareLink({ isOwner, inviteCode, publicId })
  const pending = groupPending || standingsPending

  return (
    <Collapse key={matchesRound} open>
      <section
        className={styles.summary}
        aria-label="Resumo da rodada"
        aria-busy={pending || undefined}
      >
        <h3 className={styles.title}>Resumo da rodada</h3>
        <RoundSummaryStats own={own} pointsExact={pointsExact} />
        {pending ? (
          <GroupLinesPlaceholder />
        ) : (
          <>
            {self && standings && (
              <p className={`${styles.line} ${styles.placement}`}>
                <strong>
                  {self.position}º de {standings.length}
                </strong>{' '}
                no grupo nesta rodada, com {pointsLabel(self.points)}.
              </p>
            )}
            {streak !== undefined && (
              <p className={styles.line} title={STREAK_HELP}>
                {streakLabel(streak)}.
              </p>
            )}
            {highlight && <p className={styles.line}>{highlight}.</p>}
            {lantern && <p className={styles.line}>{lantern}.</p>}
            {exacts && <p className={styles.line}>{exacts}.</p>}
            {milestoneHighlight && <p className={styles.milestone}>{milestoneHighlight}.</p>}
            {unlikelyHighlight && <p className={styles.unlikely}>{unlikelyHighlight}.</p>}
          </>
        )}
        {notice && <p className={styles.notice}>{notice}.</p>}
        {pending ? (
          <ShareActionsPlaceholder />
        ) : (
          <RoundShareActions
            groupName={groupName}
            roundLabel={roundLabel}
            streak={streak}
            postponed={scope.postponed}
            own={own}
            standings={standings}
            self={self}
            crossed={crossed}
            exactHits={exactHits}
            unlikelyExact={unlikelyExact}
            shareLink={shareLink}
          />
        )}
      </section>
    </Collapse>
  )
}
