import { useQueryClient } from '@tanstack/react-query'
import { useId, useCallback, useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import Button from '../../components/Button'
import Collapse from '../../components/Collapse'
import CreateGroupModal from '../../components/CreateGroupModal'
import GroupCard, { type GroupWithStats } from '../../components/GroupCard'
import Header from '../../components/Header'
import SkipLink, { MAIN_CONTENT_ID } from '../../components/SkipLink'
import JoinGroupModal from '../../components/JoinGroupModal'
import ErrorState from '../../components/ErrorState'
import { groupsQueryKey } from '../../lib/groupsList'
import { consumeAcceptedInvite } from '../../lib/invite'
import { useDocumentTitle } from '../../hooks/useDocumentTitle'
import { trackEvent } from '../../analytics/ga'
import { deadlineBanner, sortByUrgency } from '../../lib/dashboardStatus'
import { dismissPasskeyOffer, isPasskeyOfferPending } from '../../lib/passkeyPrompt'
import { platformAuthenticatorAvailable } from '../../lib/passkeys'
import { withoutParam } from '../../lib/searchParams'
import type { User } from '../../types'
import DashboardSkeleton from './DashboardSkeleton'
import { useRememberPainelShape } from './painelShape'
import { useDashboardGroups } from './hooks/useDashboardGroups'
import { useSeasonInvites } from './hooks/useSeasonInvites'
import { useStatusClock } from './hooks/useStatusClock'
import NextDeadlineBanner from './NextDeadlineBanner'
import PasskeyOfferCard from './PasskeyOfferCard'
import SeasonInvitesPanel from './SeasonInvitesPanel'
import styles from './DashboardPage.module.css'

interface DashboardPageProps {
  user: User
  onLogout: () => void
}

const COMPETITION_SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

function competitionSlugFromLink(searchParams: URLSearchParams): string | undefined {
  const values = searchParams.getAll('competicao')
  if (values.length !== 1) return undefined
  const [slug] = values
  return slug.length <= 100 && COMPETITION_SLUG.test(slug) ? slug : undefined
}

function EmptyState({
  canCreateGroup,
  onCreateGroup,
  onJoinGroup,
}: {
  canCreateGroup: boolean
  onCreateGroup: () => void
  onJoinGroup: () => void
}) {
  return (
    <div className={styles.emptyState}>
      <h2>Nenhum grupo ainda</h2>
      <p>Os bolões do Palpitaê são privados, entre amigos. Não existe bolão aberto para entrar.</p>
      <p>
        {canCreateGroup
          ? 'Crie o seu para ver os jogos e chamar a galera.'
          : 'Peça o link ou o código do convite a quem organiza o grupo.'}
      </p>
      <div className={styles.ctaButtons}>
        {canCreateGroup && (
          <Button
            variant="primary"
            onClick={() => {
              trackEvent('click_dashboard_criar_grupo_empty')
              onCreateGroup()
            }}
          >
            Criar grupo
          </Button>
        )}
        <Button
          variant="secondary"
          onClick={() => {
            trackEvent('click_dashboard_entrar_convite_empty')
            onJoinGroup()
          }}
        >
          Entrar com convite
        </Button>
      </div>
    </div>
  )
}

function GroupRows({ groups, nowMs }: { groups: GroupWithStats[]; nowMs: number }) {
  return (
    <ul className={styles.groupRows} role="list">
      {groups.map((group) => (
        <GroupCard
          key={group.id}
          group={group}
          nowMs={nowMs}
          onClick={() => trackEvent('click_dashboard_grupo')}
        />
      ))}
    </ul>
  )
}

function FinishedGroupsSection({ groups, nowMs }: { groups: GroupWithStats[]; nowMs: number }) {
  const [open, setOpen] = useState(true)
  const bodyId = useId()

  return (
    <section className={styles.groupsContainer} aria-label="Grupos encerrados">
      <h2 className={styles.sectionTitle}>
        <button
          type="button"
          className={styles.collapseToggle}
          aria-expanded={open}
          aria-controls={bodyId}
          onClick={() => {
            trackEvent('click_dashboard_encerrados_toggle', { open: !open })
            setOpen((v) => !v)
          }}
        >
          <span className={styles.collapseChevron} data-open={open || undefined} aria-hidden="true">
            ▾
          </span>
          Encerrados
        </button>
      </h2>
      <Collapse id={bodyId} open={open}>
        <GroupRows groups={groups} nowMs={nowMs} />
      </Collapse>
    </section>
  )
}

function GroupsList({ groups, nowMs }: { groups: GroupWithStats[]; nowMs: number }) {
  const ongoing = sortByUrgency(groups.filter((g) => g.competition_status !== 'finished'))
  const finished = groups.filter((g) => g.competition_status === 'finished')
  const banner = deadlineBanner(ongoing)

  return (
    <>
      <SeasonInvitesPanel />
      {banner && <NextDeadlineBanner banner={banner} nowMs={nowMs} />}
      <div
        className={styles.sections}
        data-columns={ongoing.length > 0 && finished.length > 0 ? 2 : 1}
      >
        {ongoing.length > 0 && (
          <section className={styles.groupsContainer} aria-labelledby="dashboard-groups-title">
            <h2 id="dashboard-groups-title" className={styles.sectionTitle}>
              Seus grupos
            </h2>
            <GroupRows groups={ongoing} nowMs={nowMs} />
          </section>
        )}
        {finished.length > 0 && <FinishedGroupsSection groups={finished} nowMs={nowMs} />}
      </div>
    </>
  )
}

function DashboardContent({
  loading,
  error,
  groups,
  nowMs,
  canCreateGroup,
  showPasskeyOffer,
  passkeyOfferPossible,
  onPasskeyOfferDone,
  onRetry,
  onCreateGroup,
  onJoinGroup,
}: {
  loading: boolean
  error: string | null
  groups: GroupWithStats[]
  nowMs: number
  canCreateGroup: boolean
  showPasskeyOffer: boolean
  passkeyOfferPossible: boolean
  onPasskeyOfferDone: () => void
  onRetry: () => void
  onCreateGroup: () => void
  onJoinGroup: () => void
}) {
  const contentRef = useRememberPainelShape(!loading && !error, groups)

  if (loading) {
    return (
      <DashboardSkeleton canCreateGroup={canCreateGroup} showPasskeyOffer={passkeyOfferPossible} />
    )
  }

  if (error) {
    return (
      <div className={styles.content}>
        <ErrorState className={styles.loadError}>
          <p>{error}</p>
          <Button variant="secondary" size="sm" onClick={onRetry}>
            Tentar novamente
          </Button>
        </ErrorState>
      </div>
    )
  }

  const offer = showPasskeyOffer ? <PasskeyOfferCard onDone={onPasskeyOfferDone} /> : null

  if (groups.length === 0) {
    return (
      <div ref={contentRef} className={styles.content}>
        {offer}
        <SeasonInvitesPanel />
        <EmptyState
          canCreateGroup={canCreateGroup}
          onCreateGroup={onCreateGroup}
          onJoinGroup={onJoinGroup}
        />
      </div>
    )
  }

  return (
    <div ref={contentRef} className={styles.content}>
      {offer}
      <GroupsList groups={groups} nowMs={nowMs} />
    </div>
  )
}

function readOpenModalState(state: unknown): 'create' | 'join' | null {
  const modal = (state as { openModal?: unknown } | null)?.openModal
  return modal === 'create' || modal === 'join' ? modal : null
}

function shouldOpenCreateModal(
  competitionFromLink: string | undefined,
  canCreateGroup: boolean,
  navModal: 'create' | 'join' | null,
): boolean {
  return competitionFromLink !== undefined || (canCreateGroup && navModal === 'create')
}

function useClearNavModal(
  navModal: 'create' | 'join' | null,
  pathname: string,
  search: string,
  navigate: ReturnType<typeof useNavigate>,
) {
  useEffect(() => {
    if (navModal) {
      void navigate({ pathname, search }, { replace: true, state: null })
    }
  }, [navModal, pathname, search, navigate])
}

export default function DashboardPage({ user, onLogout }: DashboardPageProps) {
  useDocumentTitle('Meus grupos')
  const navigate = useNavigate()
  const location = useLocation()
  const queryClient = useQueryClient()
  const [searchParams, setSearchParams] = useSearchParams()
  const pendingInvite = searchParams.get('convite') ?? undefined
  const normalizedPendingInvite = pendingInvite?.trim().toUpperCase()
  const canCreateGroup = user.feature_flags?.create_group ?? false

  const {
    groups,
    loading,
    error,
    joinOpen,
    setJoinOpen,
    matchedInviteGroupId,
    fetchGroups,
    refreshGroups,
  } = useDashboardGroups({
    userId: user.id,
    normalizedPendingInvite,
  })
  const nowMs = useStatusClock(groups, refreshGroups)
  const { settled: seasonInvitesSettled } = useSeasonInvites()

  const [competitionFromLink] = useState(() =>
    canCreateGroup && !pendingInvite ? competitionSlugFromLink(searchParams) : undefined,
  )
  const navModal = readOpenModalState(location.state)
  const [createOpen, setCreateOpen] = useState(() =>
    shouldOpenCreateModal(competitionFromLink, canCreateGroup, navModal),
  )
  const [createCompetitionSlug, setCreateCompetitionSlug] = useState(competitionFromLink)
  const pendingCreatedGroupIdRef = useRef<string | null>(null)

  function closeCreateGroup() {
    setCreateOpen(false)
    setCreateCompetitionSlug(undefined)
    const createdId = pendingCreatedGroupIdRef.current
    pendingCreatedGroupIdRef.current = null
    if (createdId) {
      void queryClient.invalidateQueries({ queryKey: groupsQueryKey, refetchType: 'none' })
      void navigate(`/grupos/${createdId}`)
    }
  }

  useEffect(() => {
    if (!competitionFromLink || !searchParams.has('competicao')) return
    setSearchParams((prev) => withoutParam(prev, 'competicao'), { replace: true })
  }, [competitionFromLink, searchParams, setSearchParams])

  useClearNavModal(navModal, location.pathname, location.search, navigate)

  const [autoJoin, setAutoJoin] = useState(
    () => !!normalizedPendingInvite && consumeAcceptedInvite(normalizedPendingInvite),
  )
  const [passkeyOffer, setPasskeyOffer] = useState<'checking' | 'show' | 'hide'>(() =>
    isPasskeyOfferPending() ? 'checking' : 'hide',
  )

  useEffect(() => {
    if (passkeyOffer !== 'checking') return
    let active = true
    void platformAuthenticatorAvailable().then((ok) => {
      if (!active) return
      if (ok) {
        dismissPasskeyOffer()
        setPasskeyOffer('show')
        return
      }
      setPasskeyOffer('hide')
    })
    return () => {
      active = false
    }
  }, [passkeyOffer])

  function handleGroupCreated(created: { id: string }) {
    pendingCreatedGroupIdRef.current = created.id
    fetchGroups(true)
  }

  const openGroupFromInvite = useCallback(
    (groupId: string, state?: { joinedGroupName: string }) => {
      void navigate(`/grupos/${groupId}`, { replace: Boolean(pendingInvite), state })
    },
    [navigate, pendingInvite],
  )

  function closeJoinGroup() {
    setJoinOpen(false)
    setAutoJoin(false)
    if (!searchParams.has('convite')) return
    setSearchParams((prev) => withoutParam(prev, 'convite'), { replace: true })
  }

  function handleGroupJoined(group: { id: string; name: string }) {
    void queryClient.invalidateQueries({ queryKey: groupsQueryKey, refetchType: 'none' })
    openGroupFromInvite(group.id, { joinedGroupName: group.name })
  }

  useEffect(() => {
    if (matchedInviteGroupId) openGroupFromInvite(matchedInviteGroupId)
  }, [matchedInviteGroupId, openGroupFromInvite])

  return (
    <div className={styles.root}>
      <SkipLink />
      <Header
        user={user}
        onCreateGroup={() => setCreateOpen(true)}
        onJoinGroup={() => setJoinOpen(true)}
        onLogout={onLogout}
      />

      <main id={MAIN_CONTENT_ID} tabIndex={-1} className={styles.main}>
        <DashboardContent
          loading={
            loading ||
            !seasonInvitesSettled ||
            Boolean(matchedInviteGroupId) ||
            passkeyOffer === 'checking'
          }
          error={error}
          groups={groups}
          nowMs={nowMs}
          canCreateGroup={canCreateGroup}
          showPasskeyOffer={passkeyOffer === 'show'}
          passkeyOfferPossible={passkeyOffer !== 'hide'}
          onPasskeyOfferDone={() => setPasskeyOffer('hide')}
          onRetry={() => fetchGroups(true)}
          onCreateGroup={() => setCreateOpen(true)}
          onJoinGroup={() => setJoinOpen(true)}
        />
      </main>

      <CreateGroupModal
        isOpen={createOpen}
        onClose={closeCreateGroup}
        onCreated={handleGroupCreated}
        preferredCompetitionSlug={createCompetitionSlug}
      />

      <JoinGroupModal
        key={pendingInvite ?? ''}
        isOpen={joinOpen}
        onClose={closeJoinGroup}
        onJoined={handleGroupJoined}
        onJoinedAfterClose={() => void queryClient.invalidateQueries({ queryKey: groupsQueryKey })}
        initialCode={pendingInvite}
        autoSubmit={autoJoin && !!pendingInvite}
      />
    </div>
  )
}
