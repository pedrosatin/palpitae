import type { MouseEvent } from 'react'
import { type Tab, type GroupDetail } from './types'
import PredictionsTab from '../../components/PredictionsTab'
import StandingsTab from '../../components/StandingsTab'
import GroupPicksTab from '../../components/GroupPicksTab'
import LeaderboardTab from '../../components/LeaderboardTab'
import MembersTab from '../../components/MembersTab'
import RankingColumn from './RankingColumn'
import { groupShareLink } from '../../lib/groupLink'
import { tiebreakSummary } from '../../lib/groupRules'
import { preseasonScheduleText } from '../../lib/preseason'
import styles from './GroupDetailPage.module.css'

interface GroupTabContentProps {
  activeTab: Tab
  groupId: string
  group: GroupDetail
  showStandings: boolean
  isAdmin: boolean
  userId: string
  showRankingColumn?: boolean
  expandRanking?: boolean
  onOpenRules?: () => void
  requestedRound?: string | null
  onRequestedRoundApplied?: () => void
  onMemberRemoved?: (userId: string) => void
  onJoinRequestDecided?: (action: 'approve' | 'reject') => void
  predictionsHref?: string
  onOpenPredictions?: (event: MouseEvent<HTMLAnchorElement>) => void
}

export default function GroupTabContent({
  activeTab,
  groupId,
  group,
  showStandings,
  isAdmin,
  userId,
  showRankingColumn = false,
  expandRanking = false,
  onOpenRules,
  requestedRound,
  onRequestedRoundApplied,
  onMemberRemoved,
  onJoinRequestDecided,
  predictionsHref,
  onOpenPredictions,
}: GroupTabContentProps) {
  const preseasonMembers = group.preseason ? (
    <MembersTab
      groupId={groupId}
      currentUserId={userId}
      canManage={false}
      expectedMembers={group.member_count}
    />
  ) : null
  const pendingRanking =
    group.preseason || group.ranking_pending ? (
      <p className={styles.rulesSummary}>
        O ranking começa depois que os primeiros palpites forem pontuados.
      </p>
    ) : null
  const preseasonStandings = group.preseason ? (
    <p className={styles.rulesSummary}>
      {preseasonScheduleText(group.preseason)} A tabela aparece aqui quando a
      primeira rodada for publicada.
    </p>
  ) : null

  const shareLink = groupShareLink({
    isOwner: isAdmin,
    inviteCode: group.invite_code,
    publicId: group.public_id,
  })

  return (
    <div className={styles.tabContent}>
      {activeTab === 'predictions' && (
        <div className={showRankingColumn ? styles.withRanking : undefined}>
          <div className={styles.mainColumn}>
            {preseasonMembers ?? (
              <PredictionsTab
                key={`${userId}:${groupId}`}
                groupId={groupId}
                groupName={group.name}
                competitionId={group.competition_id}
                userId={userId}
                pointsExact={group.points_exact}
                initialRound={requestedRound}
                onInitialRoundApplied={onRequestedRoundApplied}
                inviteCode={group.invite_code}
                publicId={group.public_id}
                isOwner={isAdmin}
                memberCount={group.member_count}
                doubleMatchEnabled={group.double_match_enabled !== false}
              />
            )}
          </div>
          {showRankingColumn && (
            <RankingColumn
              group={group}
              groupId={groupId}
              userId={userId}
              expanded={expandRanking}
              emptyRanking={pendingRanking}
              onOpenRules={onOpenRules}
              shareLink={shareLink}
            />
          )}
        </div>
      )}
      {activeTab === 'standings' &&
        showStandings &&
        (preseasonStandings ?? (
          <StandingsTab
            key={`${userId}:${groupId}:${group.competition_id}`}
            userId={userId}
            competitionId={group.competition_id}
            groupId={groupId}
            groupName={group.name}
            competitionType={group.competition_type}
            competitionCode={group.competition_code}
            predictionsHref={predictionsHref}
            onOpenPredictions={onOpenPredictions}
          />
        ))}
      {activeTab === 'group-picks' &&
        (preseasonMembers ?? (
          <GroupPicksTab
            groupId={groupId}
            competitionId={group.competition_id}
            groupName={group.name}
            predictionsVisibility={group.predictions_visibility}
          />
        ))}
      {activeTab === 'leaderboard' &&
        (pendingRanking ?? (
          <LeaderboardTab
            groupId={groupId}
            currentUserId={userId}
            competitionType={group.competition_type}
            expectedRows={group.member_count}
            tiebreakNote={tiebreakSummary(group.points_exact, group.points_winner)}
            onOpenRules={onOpenRules}
            groupName={group.name}
            shareLink={shareLink}
          />
        ))}
      {activeTab === 'members' && isAdmin && (
        <MembersTab
          groupId={groupId}
          currentUserId={userId}
          expectedMembers={group.member_count}
          expectedRequests={group.pending_join_request_count}
          onMemberRemoved={onMemberRemoved}
          onJoinRequestDecided={onJoinRequestDecided}
        />
      )}
    </div>
  )
}
