import { useQueryClient } from '@tanstack/react-query'
import { Suspense, useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useLocation, useNavigate, useParams, Navigate } from 'react-router-dom'
import Collapse from '../../components/Collapse'
import CreateGroupModal from '../../components/CreateGroupModal'
import Header from '../../components/Header'
import SkipLink, { MAIN_CONTENT_ID } from '../../components/SkipLink'
import JoinGroupModal from '../../components/JoinGroupModal'
import GroupRulesModal from '../../components/GroupRulesModal'
import PredictionsSkeleton from '../../components/PredictionsTab/PredictionsSkeleton'
import {
  GroupHeader,
  GroupHeaderPlaceholder,
  GroupTestingNotice,
  type GroupAccount,
} from './GroupHeader'
import { lazyWithReload } from '../../lib/chunkRecovery'
import { RenameGroupModal } from './RenameGroupModal'
import Button from '../../components/Button'
import ErrorState from '../../components/ErrorState'
import ErrorBoundary, { TabError } from '../../components/ErrorBoundary'
import { apiFetch } from '../../lib/api'
import { buildApiUrl } from '../../config'
import { preseasonScheduleText } from '../../lib/preseason'
import { groupsQueryKey } from '../../lib/groupsList'
import { useDocumentTitle } from '../../hooks/useDocumentTitle'
import { useMediaQuery } from '../../hooks/useMediaQuery'
import styles from './GroupDetailPage.module.css'
import { type User, TAB_LABELS, isGroupId, parseGroupDetail } from './types'
import { useExpectedPreseason, useRememberPreseason } from './preseasonShape'
import GroupTabs from './GroupTabs'
import GroupTabContent from './GroupTabContent'
import GroupSoloInviteBanner from './GroupSoloInviteBanner'
import ContinueSeasonBanner from './ContinueSeasonBanner'
import {
  GROUP_LOAD_ERROR,
  GROUP_NOT_FOUND,
  useGroupDetail,
  useGroupTabs,
  useGroupActions,
} from './hooks'
import { continueGroupSeason } from '../../lib/seasonInvites'
import { trackEvent } from '../../analytics/ga'

interface GroupDetailPageProps {
  user: User
  onLogout: () => void
}

const GroupInviteDialog = lazyWithReload(() => import('./GroupInviteDialog'))

const JOINED_NOTICE_MS = 6000
const RANKING_COLUMN_QUERY = '(min-width: 1120px)'

interface GroupPageFrameProps extends GroupDetailPageProps {
  renderHeader?: (account: GroupAccount) => ReactNode
  modals?: ReactNode
  children: ReactNode
}

function GroupPageFrame({ user, onLogout, renderHeader, modals, children }: GroupPageFrameProps) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [createOpen, setCreateOpen] = useState(false)
  const [joinOpen, setJoinOpen] = useState(false)

  function openGroup(nextGroup: { id: string }) {
    void queryClient.invalidateQueries({ queryKey: groupsQueryKey, refetchType: 'none' })
    navigate(`/grupos/${nextGroup.id}`)
  }

  return (
    <>
      <SkipLink />
      {renderHeader ? (
        renderHeader({
          user,
          onLogout,
          onCreate: () => setCreateOpen(true),
          onJoin: () => setJoinOpen(true),
        })
      ) : (
        <Header
          user={user}
          onCreateGroup={() => setCreateOpen(true)}
          onJoinGroup={() => setJoinOpen(true)}
          onLogout={onLogout}
        />
      )}
      <main id={MAIN_CONTENT_ID} tabIndex={-1} className={styles.root}>{children}</main>
      <CreateGroupModal
        isOpen={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreated={openGroup}
      />
      <JoinGroupModal isOpen={joinOpen} onClose={() => setJoinOpen(false)} onJoined={openGroup} />
      {modals}
    </>
  )
}

function BackToGroups() {
  return (
    <Link to="/" className={styles.backLink}>
      ← Voltar para Meus grupos
    </Link>
  )
}

function GroupNotFound() {
  useDocumentTitle(undefined)
  return (
    <>
      <div role="alert">
        <h1 className={styles.errorTitle}>{GROUP_NOT_FOUND}</h1>
        <p className={styles.errorText}>
          Este grupo não existe ou você não tem mais acesso a ele.
        </p>
      </div>
      <BackToGroups />
    </>
  )
}

function GroupLoadError({ onRetry, retrying }: { onRetry: () => void; retrying: boolean }) {
  return (
    <>
      <ErrorState className={styles.loadError}>
        <p>{GROUP_LOAD_ERROR}</p>
        <Button
          variant="secondary"
          size="sm"
          disabled={retrying}
          onClick={() => {
            trackEvent('click_group_detail_tentar_novamente')
            onRetry()
          }}
        >
          Tentar novamente
        </Button>
      </ErrorState>
      <BackToGroups />
    </>
  )
}

function PredictionsLoading({
  groupId,
  userId,
  rankingColumn,
}: {
  groupId: string
  userId: string
  rankingColumn: boolean
}) {
  return (
    <div className={styles.tabContent}>
      <div className={rankingColumn ? styles.withRanking : undefined}>
        <div className={styles.mainColumn}>
          <PredictionsSkeleton groupId={groupId} userId={userId} label="Carregando grupo..." />
        </div>
      </div>
    </div>
  )
}

/**
 * Lê o id da rota. Id ausente volta para a home e id com formato inválido mostra
 * "Grupo não encontrado", então nenhuma requisição sai para a API com ele.
 */
export default function GroupDetailPage({ user, onLogout }: GroupDetailPageProps) {
  const { groupId } = useParams<{ groupId: string }>()

  if (!groupId) return <Navigate to="/" replace />

  if (!isGroupId(groupId)) {
    return (
      <GroupPageFrame user={user} onLogout={onLogout}>
        <GroupNotFound />
      </GroupPageFrame>
    )
  }

  return <GroupDetailContent groupId={groupId} user={user} onLogout={onLogout} />
}

interface GroupDetailContentProps extends GroupDetailPageProps {
  groupId: string
}

function GroupDetailContent({ groupId, user, onLogout }: GroupDetailContentProps) {
  const navigate = useNavigate()
  const location = useLocation()

  const { group, setGroup, loading, error, retry, retrying } = useGroupDetail(groupId)
  const {
    activeTab: requestedTab,
    showStandings,
    tabHref,
    handleTabClick,
    requestedRound,
    clearRequestedRound,
  } = useGroupTabs(group)
  const rankingColumn = useMediaQuery(RANKING_COLUMN_QUERY)
  const expectsPreseason = useExpectedPreseason(groupId, user.id)
  useRememberPreseason(groupId, group)
  const activeTab = rankingColumn && requestedTab === 'leaderboard' ? 'predictions' : requestedTab
  const {
    leaveGroup,
    leaving,
    deleteGroup,
    deleting,
    rotateInvite,
    rotatingInvite,
    confirmDialog,
  } = useGroupActions(groupId, user)

  const [settingsVersion, setSettingsVersion] = useState(0)
  const [renameOpen, setRenameOpen] = useState(false)
  const [inviteOpen, setInviteOpen] = useState(false)
  const [inviteLoaded, setInviteLoaded] = useState(false)
  const [rulesOpen, setRulesOpen] = useState(false)

  const isAdmin = group?.is_admin ?? false
  const isFinished = group?.competition_status === 'finished'
  const inviteCode = isAdmin && !isFinished ? group?.invite_code : null
  const publicId =
    !isFinished && (isAdmin || group?.join_requests_enabled !== false) ? group?.public_id : null

  function openInvite() {
    trackEvent('click_group_detail_abrir_convite', { open: true })
    setInviteLoaded(true)
    setInviteOpen(true)
  }

  useDocumentTitle(group ? `${group.name} — ${TAB_LABELS[activeTab]}` : undefined)

  const [joinedGroupName, setJoinedGroupName] = useState(
    () => (location.state as { joinedGroupName?: string } | null)?.joinedGroupName ?? null,
  )
  const lastJoinedGroupNameRef = useRef<string | null>(joinedGroupName)
  if (joinedGroupName) lastJoinedGroupNameRef.current = joinedGroupName

  useEffect(() => {
    if (!(location.state as { joinedGroupName?: string } | null)?.joinedGroupName) return
    navigate({ pathname: location.pathname, search: location.search }, { replace: true })
  }, [location.state, location.pathname, location.search, navigate])

  const groupShown = Boolean(group) && !loading && !error
  useEffect(() => {
    if (!joinedGroupName || !groupShown) return
    const timer = setTimeout(() => setJoinedGroupName(null), JOINED_NOTICE_MS)
    return () => clearTimeout(timer)
  }, [joinedGroupName, groupShown])

  function openRename() {
    if (!group) return
    trackEvent('click_group_detail_menu_editar_nome')
    setRenameOpen(true)
  }

  async function handleContinueSeasonFromMenu() {
    if (!group?.next_season) return
    if (group.next_season.successor_group_id) {
      trackEvent('click_group_open_next_season')
      void navigate(`/grupos/${group.next_season.successor_group_id}`)
      return
    }
    trackEvent('click_group_continue_season')
    try {
      const result = await continueGroupSeason(groupId)
      setGroup((prev) =>
        prev?.next_season
          ? {
              ...prev,
              next_season: { ...prev.next_season, successor_group_id: result.group.id },
            }
          : prev,
      )
      void navigate(`/grupos/${result.group.id}`)
    } catch (err) {
      window.alert(err instanceof Error ? err.message : 'Não foi possível continuar o grupo')
    }
  }

  async function handlePointsClassifiedChanged() {
    const response = await apiFetch(buildApiUrl(`/groups/${encodeURIComponent(groupId)}`))
    const refreshed = response.ok ? parseGroupDetail(await response.json()) : null
    if (!refreshed) throw new Error('Pontuação salva. Recarregue a página para atualizar o grupo.')
    setGroup(refreshed)
    setSettingsVersion((value) => value + 1)
  }

  function handleGroupRenamed(name: string) {
    setGroup((prev) => (prev ? { ...prev, name } : prev))
  }

  function handleJoinRequestsEnabledChanged(enabled: boolean) {
    setGroup((prev) => (prev ? { ...prev, join_requests_enabled: enabled } : prev))
  }

  function handleDoubleMatchEnabledChanged(enabled: boolean) {
    setGroup((prev) => (prev ? { ...prev, double_match_enabled: enabled } : prev))
  }

  function handleJoinRequestDecided(action: 'approve' | 'reject') {
    setGroup((prev) =>
      prev
        ? {
            ...prev,
            pending_join_request_count: Math.max(0, (prev.pending_join_request_count ?? 1) - 1),
            ...(action === 'approve' ? { member_count: (prev.member_count ?? 0) + 1 } : {}),
          }
        : prev,
    )
  }

  function handleMemberRemoved() {
    setGroup((prev) =>
      prev ? { ...prev, member_count: Math.max(0, (prev.member_count ?? 1) - 1) } : prev,
    )
  }

  function handleRotateInvite() {
    rotateInvite((inviteCode) =>
      setGroup((prev) => (prev ? { ...prev, invite_code: inviteCode } : prev)),
    )
  }

  const modals = (
    <>
      <RenameGroupModal
        isOpen={renameOpen}
        onClose={() => setRenameOpen(false)}
        groupId={groupId}
        currentName={group?.name ?? ''}
        currentPointsClassified={group?.points_classified ?? 0}
        currentJoinRequestsEnabled={group?.join_requests_enabled ?? true}
        currentDoubleMatchEnabled={group?.double_match_enabled}
        onPointsClassifiedChanged={handlePointsClassifiedChanged}
        onRenamed={handleGroupRenamed}
        onJoinRequestsEnabledChanged={handleJoinRequestsEnabledChanged}
        onDoubleMatchEnabledChanged={handleDoubleMatchEnabledChanged}
      />
      {group && (
        <GroupRulesModal isOpen={rulesOpen} onClose={() => setRulesOpen(false)} group={group} />
      )}
      {group && inviteLoaded && (
        <Suspense fallback={null}>
          <GroupInviteDialog
            isOpen={inviteOpen}
            onClose={() => setInviteOpen(false)}
            groupName={group.name}
            memberCount={group.member_count}
            inviteCode={inviteCode}
            publicId={publicId}
            rotating={rotatingInvite}
            onRotate={handleRotateInvite}
            confirmation={inviteOpen ? confirmDialog : null}
          />
        </Suspense>
      )}
      {!inviteOpen && confirmDialog}
    </>
  )

  let content
  if (loading) {
    content =
      activeTab === 'predictions' && !expectsPreseason ? (
        <PredictionsLoading groupId={groupId} userId={user.id} rankingColumn={rankingColumn} />
      ) : (
        <p className={styles.loadingText}>Carregando grupo...</p>
      )
  } else if (error || !group) {
    content =
      error === GROUP_LOAD_ERROR ? (
        <GroupLoadError onRetry={retry} retrying={retrying} />
      ) : (
        <GroupNotFound />
      )
  } else {
    content = (
      <>
        <Collapse open={Boolean(joinedGroupName)} appear>
          {lastJoinedGroupNameRef.current && (
            <p className={styles.joinedNotice} role="status">
              Você entrou em {lastJoinedGroupNameRef.current}
            </p>
          )}
        </Collapse>

        <GroupTestingNotice group={group} />
        {isAdmin && group.next_season && (
          <ContinueSeasonBanner
            groupId={groupId}
            nextSeason={group.next_season}
            onContinued={(successorGroupId) =>
              setGroup((prev) =>
                prev?.next_season
                  ? {
                      ...prev,
                      next_season: {
                        ...prev.next_season,
                        successor_group_id: successorGroupId,
                      },
                    }
                  : prev,
              )
            }
          />
        )}
        {isAdmin && !isFinished && group.member_count === 1 && inviteCode && (
          <GroupSoloInviteBanner groupName={group.name} inviteCode={inviteCode} />
        )}
        {group.preseason && (
          <section className={styles.preseason} aria-labelledby="preseason-title">
            <h2 id="preseason-title">Pré-temporada</h2>
            <p>{preseasonScheduleText(group.preseason)} Os palpites abrem quando a primeira rodada estiver disponível.</p>
          </section>
        )}

        <ErrorBoundary
          resetKey={`${groupId}:${activeTab}`}
          fallback={(reset) => <TabError onRetry={reset} />}
        >
          <GroupTabContent
            key={settingsVersion}
            activeTab={activeTab}
            groupId={groupId}
            group={group}
            showStandings={showStandings}
            isAdmin={isAdmin}
            userId={user.id}
            showRankingColumn={rankingColumn}
            expandRanking={requestedTab === 'leaderboard'}
            onOpenRules={() => setRulesOpen(true)}
            requestedRound={requestedRound}
            onRequestedRoundApplied={clearRequestedRound}
            onMemberRemoved={handleMemberRemoved}
            onJoinRequestDecided={handleJoinRequestDecided}
            predictionsHref={tabHref('predictions')}
            onOpenPredictions={(event) => handleTabClick(event, 'predictions')}
          />
        </ErrorBoundary>
      </>
    )
  }

  return (
    <GroupPageFrame
      user={user}
      onLogout={onLogout}
      modals={modals}
      renderHeader={
        group && !loading && !error
          ? (account) => (
              <GroupHeader
                group={group}
                account={account}
                isAdmin={isAdmin}
                membersHref={isAdmin ? tabHref('members') : undefined}
                membersActive={activeTab === 'members'}
                onMembersClick={(event) => handleTabClick(event, 'members')}
                pendingCount={isAdmin ? group.pending_join_request_count : undefined}
                onOpenInvite={inviteCode || publicId ? openInvite : undefined}
                onOpenRename={openRename}
                onOpenRules={() => setRulesOpen(true)}
                onContinueSeason={
                  group.next_season ? () => void handleContinueSeasonFromMenu() : undefined
                }
                continueSeasonLabel={
                  group.next_season?.successor_group_id
                    ? `Abrir grupo ${group.next_season.season}`
                    : 'Continuar na próxima temporada'
                }
                onDeleteGroup={deleteGroup}
                deleting={deleting}
                onLeaveGroup={leaveGroup}
                leaving={leaving}
                tabs={
                  <GroupTabs
                    activeTab={activeTab}
                    showStandings={showStandings}
                    showLeaderboard={!rankingColumn}
                    tabHref={tabHref}
                    onTabClick={handleTabClick}
                  />
                }
              />
            )
          : loading
            ? () => <GroupHeaderPlaceholder />
            : undefined
      }
    >
      {content}
    </GroupPageFrame>
  )
}
