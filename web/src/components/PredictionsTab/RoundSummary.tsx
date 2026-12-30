import { useQuery } from '@tanstack/react-query'
import { trackEvent } from '../../analytics/ga'
import { useRoundStandings } from '../../hooks/useRoundStandings'
import { groupPredictionsQueryOptions } from '../../lib/groupPredictions'
import type { GroupMember } from '../../lib/groupReminder'
import {
  EXACT_MILESTONES,
  exactMilestoneHighlightText,
  type ExactMilestone,
} from '../../lib/exactMilestones'
import { unlikelyExactHighlightText } from '../../lib/unlikelyExact'
import { groupShareLink } from '../../lib/groupLink'
import {
  doubledExact,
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
import {
  doubledExactText,
  exactScorersText,
  highlightText,
  lanternText,
  roundHeadline,
} from '../../lib/roundSummaryText'
import Collapse from '../Collapse'
import type { Match, Prediction } from '../MatchCard/types'
import { RoundShareActions, RoundShareButton, useRoundShare } from './RoundShareActions'
import SharePanel from './SharePanel'
import { GroupLinesPlaceholder, ShareButtonPlaceholder } from './RoundSummaryPlaceholders'
import { RoundSummaryStats } from './RoundSummaryStats'
import styles from './RoundSummary.module.css'

interface RoundSummaryProps {
  groupId: string
  groupName?: string
  roundLabel: string
  selectedRound?: string | null
  groupDataEnabled?: boolean
  roundMatches: Match[]
  predictions: Map<string, Prediction>
  pointsExact: number
  inviteCode?: string | null
  publicId?: string | null
  isOwner?: boolean
  doubleMatchEnabled?: boolean
}

function asExactMilestones(values: number[] | undefined): ExactMilestone[] {
  if (!values?.length) return []
  const allowed = new Set<number>(EXACT_MILESTONES)
  return values.filter((v): v is ExactMilestone => allowed.has(v))
}

function resolveScopedRound(roundMatches: Match[]): string | undefined {
  const first = roundMatches[0]?.round
  if (!first) return undefined
  return roundMatches.every((m) => m.round === first) ? first : undefined
}

function useGroupRoundData(
  groupId: string,
  scope: ReturnType<typeof roundScope>,
  groupDataEnabled: boolean,
  roundMatches: Match[],
) {
  const enabled = scope !== null && groupDataEnabled
  const finishedKey = scope ? scope.finished.map((m) => m.id).join(',') : ''
  const round = resolveScopedRound(roundMatches)
  const query = useQuery({
    ...groupPredictionsQueryOptions<{
      self_user_id?: string
      members?: GroupMember[]
      predictions?: GroupRoundPick[]
    }>(groupId, round),
    enabled,
  })
  const body = query.data
  const pending = scope !== null && (!groupDataEnabled || query.isPending)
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
  groupDataEnabled = true,
  roundMatches,
  predictions,
  pointsExact,
  inviteCode,
  publicId,
  isOwner = false,
  doubleMatchEnabled = true,
}: RoundSummaryProps) {
  const scope = roundScope(roundMatches)
  const matchesRound = roundMatches[0]?.round ?? ''
  const { data: groupData, pending: groupPending } = useGroupRoundData(
    groupId, scope, groupDataEnabled, roundMatches,
  )
  const {
    round: referenceRound,
    standings: roundStandings,
    loading: standingsPending,
  } = useRoundStandings(groupId, scope !== null)

  const roundShare = useRoundShare(matchesRound)
  if (roundMatches.length === 0) return null
  if (!scope) {
    return (
      <Collapse key={matchesRound} open={false}>
        {null}
      </Collapse>
    )
  }

  const ownPicks = [...predictions.values()]
  const own = tallyRound(scope.finished, ownPicks, pointsExact)
  const doubled = doubleMatchEnabled ? doubledExact(scope.finished, ownPicks, pointsExact) : null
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
  const exacts = standings ? exactScorersText(roundExactScorers(standings), pointsExact) : null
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

  const canShareRound = Boolean(self && standings)
  let action = null
  if (pending) action = <ShareButtonPlaceholder groupId={groupId} />
  else if (self && standings)
    action = (
      <RoundShareButton
        sharing={roundShare.sharing}
        onShare={() =>
          void roundShare.share({
            groupName,
            roundLabel,
            streak,
            postponed: scope.postponed,
            own,
            standings,
            self,
            doubled,
            pointsExact,
          })
        }
      />
    )

  return (
    <Collapse key={matchesRound} open>
      <SharePanel
        label="Resumo da rodada"
        title="Resumo da rodada"
        meta={roundHeadline(pending ? null : standings, own, pointsExact)}
        busy={pending}
        action={action}
        status={
          canShareRound &&
          roundShare.failed && (
            <p className={styles.headerError} role="alert">
              Não foi possível gerar a imagem neste navegador.
            </p>
          )
        }
        onToggle={(expanded) =>
          trackEvent('click_resumo_rodada_expandir', { expanded: expanded ? 1 : 0 })
        }
      >
        <RoundSummaryStats own={own} pointsExact={pointsExact} />
        {pending ? (
          <GroupLinesPlaceholder groupId={groupId} />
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
        {doubled && <p className={styles.milestone}>{doubledExactText(doubled)}.</p>}
        {notice && <p className={styles.notice}>{notice}.</p>}
        {!pending && (
          <RoundShareActions
            groupName={groupName}
            crossed={crossed}
            exactHits={exactHits}
            unlikelyExact={unlikelyExact}
            shareLink={shareLink}
          />
        )}
      </SharePanel>
    </Collapse>
  )
}
