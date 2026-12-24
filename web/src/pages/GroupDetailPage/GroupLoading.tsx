import type { ReactNode } from 'react'
import GroupPicksSkeleton from '../../components/GroupPicksTab/GroupPicksSkeleton'
import LeaderboardSkeleton from '../../components/LeaderboardTab/LeaderboardSkeleton'
import MembersSkeleton from '../../components/MembersTab/MembersSkeleton'
import PredictionsSkeleton from '../../components/PredictionsTab/PredictionsSkeleton'
import StandingsSkeleton from '../../components/StandingsTab/StandingsSkeleton'
import styles from './GroupDetailPage.module.css'
import { useGroupShape } from './groupShape'
import { useExpectedPreseason } from './preseasonShape'
import { RankingColumnSkeleton } from './RankingColumn'
import type { Tab } from './types'

const LABEL = 'Carregando grupo...'

type GroupLoadingProps = {
  groupId: string
  userId: string
  tab: Tab
  rankingColumn: boolean
  requestedTab: Tab
}

type TabContext = {
  groupId: string
  userId: string
  preseason: boolean
  shape: ReturnType<typeof useGroupShape>
}

function skeletonForTab(tab: Tab, context: TabContext): ReactNode {
  const { groupId, userId, preseason, shape } = context
  switch (tab) {
    case 'predictions':
      return preseason ? (
        <MembersSkeleton groupId={groupId} members={shape.members} label={LABEL} />
      ) : (
        <PredictionsSkeleton groupId={groupId} userId={userId} label={LABEL} />
      )
    case 'group-picks':
      return preseason ? (
        <MembersSkeleton groupId={groupId} members={shape.members} label={LABEL} />
      ) : (
        <GroupPicksSkeleton groupId={groupId} label={LABEL} />
      )
    case 'leaderboard':
      return preseason || shape.rankingPending ? null : (
        <LeaderboardSkeleton
          groupId={groupId}
          expectedRows={shape.members}
          showTurno={shape.showTurno}
          label={LABEL}
        />
      )
    case 'standings':
      return preseason || !shape.standingsKnown ? null : (
        <StandingsSkeleton scopeKey={groupId} label={LABEL} />
      )
    case 'members':
      return null
  }
}

export default function GroupLoading({ groupId, userId, tab, rankingColumn, requestedTab }: GroupLoadingProps) {
  const preseason = useExpectedPreseason(groupId, userId)
  const shape = useGroupShape(groupId, userId)
  const skeleton = skeletonForTab(tab, { groupId, userId, preseason, shape })

  if (!skeleton) return <p className={styles.loadingText}>{LABEL}</p>

  return (
    <div className={styles.tabContent}>
      {tab === 'predictions' ? (
        <div className={rankingColumn ? styles.withRanking : undefined}>
          <div className={styles.mainColumn}>{skeleton}</div>
          {rankingColumn && !preseason && !shape.rankingPending && (
            <RankingColumnSkeleton
              groupId={groupId}
              expectedRows={shape.members}
              expanded={requestedTab === 'leaderboard'}
              showTurno={shape.showTurno}
            />
          )}
        </div>
      ) : (
        skeleton
      )}
    </div>
  )
}
