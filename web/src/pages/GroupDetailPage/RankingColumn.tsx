import { trackEvent } from '../../analytics/ga'
import ErrorBoundary, { TabError } from '../../components/ErrorBoundary'
import LeaderboardTab from '../../components/LeaderboardTab'
import CompactLeaderboardSkeleton from '../../components/LeaderboardTab/CompactLeaderboardSkeleton'
import { buildGroupRules, tiebreakSummary } from '../../lib/groupRules'
import styles from './GroupDetailPage.module.css'
import type { GroupDetail } from './types'

interface RankingColumnProps {
  group: GroupDetail
  groupId: string
  userId: string
  expanded: boolean
  emptyRanking?: React.ReactNode
  onOpenRules?: () => void
  shareLink?: string | null
}

/** Coluna do desktop: ranking sempre visível ao lado dos jogos, com o resumo da pontuação. */
export function RankingColumnSkeleton(props: {
  groupId: string
  expectedRows?: number
  expanded: boolean
  showTurno: boolean
}) {
  return (
    <div className={styles.rankingColumn}>
      <h2 className={styles.rankingTitle}>Ranking</h2>
      <CompactLeaderboardSkeleton {...props} />
    </div>
  )
}

export default function RankingColumn({
  group,
  groupId,
  userId,
  expanded,
  onOpenRules,
  emptyRanking,
  shareLink = null,
}: RankingColumnProps) {
  const rules = buildGroupRules(group)
  return (
    <aside className={styles.rankingColumn} aria-labelledby="ranking-column-title">
      <h2 id="ranking-column-title" className={styles.rankingTitle}>
        Ranking
      </h2>
      <ErrorBoundary resetKey={groupId} fallback={(reset) => <TabError onRetry={reset} />}>
        {emptyRanking ?? (
          <LeaderboardTab
            groupId={groupId}
            currentUserId={userId}
            competitionType={group.competition_type}
            compact
            defaultExpanded={expanded}
            expectedRows={group.member_count}
            groupName={group.name}
            shareLink={shareLink}
          />
        )}
      </ErrorBoundary>
      <h2 className={`${styles.rankingTitle} ${styles.rulesHeading}`}>Como pontua</h2>
      <p className={styles.rulesSummary}>
        {[...rules.scoring, tiebreakSummary(group.points_exact, group.points_winner)].join(' ')}
      </p>
      {onOpenRules && (
        <button
          type="button"
          className={styles.rulesAll}
          onClick={() => {
            trackEvent('click_leaderboard_como_pontua')
            onOpenRules()
          }}
        >
          Regras completas
        </button>
      )}
    </aside>
  )
}
