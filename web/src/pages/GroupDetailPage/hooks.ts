import { queryOptions, useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useSearchParams, useNavigate, useLocation } from 'react-router-dom'
import { trackEvent } from '../../analytics/ga'
import { useConfirm } from '../../components/ConfirmModal'
import { buildApiUrl } from '../../config'
import { livePartialQueryKey } from '../../hooks/useLivePartial'
import { roundStandingsQueryKey } from '../../hooks/useRoundStandings'
import { apiFetch, CONNECTION_ERROR, readApiError } from '../../lib/api'
import { prefetchOwnPredictions } from '../../components/PredictionsTab/usePredictionsTab'
import { competitionMatchesQueryOptions } from '../../lib/competitionMatches'
import { groupMembersQueryKey, groupMembersQueryOptions } from '../../lib/groupMembers'
import { groupPredictionsQueryKey } from '../../lib/groupPredictions'
import { groupsListQueryOptions, invalidateGroupsList } from '../../lib/groupsList'
import { isStandingsTabEligible } from '../../lib/standings'
import { UNEXPECTED_RESPONSE } from '../../lib/responseShape'
import { withoutParam } from '../../lib/searchParams'
import { useRememberGroupShape } from './groupShape'
import { useRememberPreseason } from './preseasonShape'
import {
  type Tab,
  type GroupDetail,
  type User,
  DEFAULT_TAB,
  parseGroupDetail,
  parseTab,
} from './types'

function paramsForTab(params: URLSearchParams, tab: Tab): URLSearchParams {
  const next = withoutParam(params, 'rodada')
  if (tab === DEFAULT_TAB) {
    next.delete('tab')
  } else {
    next.set('tab', tab)
  }
  return next
}

export const GROUP_NOT_FOUND = 'Grupo não encontrado'
export const GROUP_LOAD_ERROR = 'Não foi possível carregar o grupo'

export function groupDetailQueryKey(groupId: string) {
  return ['groups', 'detail', groupId] as const
}

function fetchGroupDetail(groupId: string): Promise<GroupDetail> {
  return apiFetch(buildApiUrl(`/groups/${encodeURIComponent(groupId)}`))
    .then((r) => {
      if (r.status === 404) throw new Error(GROUP_NOT_FOUND)
      if (!r.ok) throw new Error(GROUP_LOAD_ERROR)
      return r.json() as Promise<unknown>
    })
    .then((body) => {
      const detail = parseGroupDetail(body)
      if (!detail) throw new Error(UNEXPECTED_RESPONSE)
      return detail
    })
}

export function groupDetailQueryOptions(groupId: string) {
  return queryOptions({
    queryKey: groupDetailQueryKey(groupId),
    queryFn: () => fetchGroupDetail(groupId),
  })
}

export function useGroupDetail(groupId: string | undefined) {
  const queryClient = useQueryClient()
  const query = useQuery({
    ...groupDetailQueryOptions(groupId ?? ''),
    enabled: Boolean(groupId),
    refetchInterval: (query) => query.state.data?.preseason ? 60_000 : false,
  })

  useRememberPreseason(groupId, query.data)
  useRememberGroupShape(groupId, query.data ?? null)

  const setGroup = useCallback(
    (updater: GroupDetail | null | ((prev: GroupDetail | null) => GroupDetail | null)) => {
      if (!groupId) return
      queryClient.setQueryData<GroupDetail | undefined>(groupDetailQueryKey(groupId), (prev) => {
        const current = prev ?? null
        const next = typeof updater === 'function' ? updater(current) : updater
        return next ?? undefined
      })
    },
    [groupId, queryClient],
  )

  return {
    group: groupId ? (query.data ?? null) : null,
    setGroup,
    loading: groupId ? query.isPending : true,
    error: !query.isError
      ? null
      : query.error.message === GROUP_NOT_FOUND
        ? GROUP_NOT_FOUND
        : GROUP_LOAD_ERROR,
    retry: () => void query.refetch(),
    retrying: query.isFetching,
  }
}

export function usePrefetchTabData(
  groupId: string,
  userId: string,
  tab: Tab,
  rankingColumn: boolean,
) {
  const queryClient = useQueryClient()
  const initial = useRef({ userId, tab, rankingColumn })

  useEffect(() => {
    const { userId, tab, rankingColumn } = initial.current
    if (tab === 'predictions') {
      prefetchOwnPredictions(queryClient, userId, groupId)
      void queryClient.prefetchQuery(groupsListQueryOptions(userId))
      const listed = queryClient
        .getQueryData(groupsListQueryOptions(userId).queryKey)
        ?.groups.find((group) => group.id === groupId)
      if (listed) {
        void queryClient.prefetchQuery(competitionMatchesQueryOptions(listed.competition_id))
      }
    }
    if (rankingColumn || tab === 'leaderboard') {
      void queryClient.prefetchQuery(groupMembersQueryOptions(groupId))
    }
  }, [groupId, queryClient])
}

export function useGroupTabs(group: GroupDetail | null) {
  const [searchParams, setSearchParams] = useSearchParams()
  const { pathname } = useLocation()
  const rawTab = parseTab(searchParams.get('tab'))
  const requestedRound = searchParams.get('rodada')
  const showStandings = isStandingsTabEligible(group?.competition_type, group?.competition_code)
  const hiddenTab =
    group !== null &&
    ((rawTab === 'standings' && !showStandings) || (rawTab === 'members' && !group.is_admin))
  const activeTab = hiddenTab ? DEFAULT_TAB : rawTab

  function setActiveTab(tab: Tab) {
    trackEvent('click_group_detail_tab', { tab })
    setSearchParams((prev) => paramsForTab(prev, tab), { replace: true })
  }

  function clearRequestedRound() {
    setSearchParams((prev) => withoutParam(prev, 'rodada'), { replace: true })
  }

  function tabHref(tab: Tab): string {
    const qs = paramsForTab(searchParams, tab).toString()
    if (tab === DEFAULT_TAB) return qs ? `${pathname}?${qs}` : pathname
    return `?${qs}`
  }

  function handleTabClick(e: React.MouseEvent<HTMLAnchorElement>, tab: Tab) {
    if (!e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey) {
      e.preventDefault()
      setActiveTab(tab)
    }
  }

  return {
    activeTab,
    showStandings,
    tabHref,
    handleTabClick,
    requestedRound,
    clearRequestedRound,
  }
}

export function useGroupActions(groupId: string | undefined, user: User) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [leaving, setLeaving] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [rotatingInvite, setRotatingInvite] = useState(false)
  const { confirm, confirmDialog } = useConfirm()

  async function leaveGroup() {
    if (!groupId) return
    trackEvent('click_group_detail_menu_sair')

    const ok = await confirm({
      title: 'Sair do grupo',
      message: 'Tem certeza que deseja sair deste grupo?',
      confirmLabel: 'Sair',
      danger: true,
    })
    if (!ok) return

    setLeaving(true)

    try {
      const res = await apiFetch(
        buildApiUrl(
          `/groups/${encodeURIComponent(groupId)}/members/${encodeURIComponent(user.id)}`,
        ),
        {
          method: 'DELETE',
        },
      )

      if (!res.ok) {
        window.alert(await readApiError(res, 'Erro ao sair do grupo'))
        return
      }

      queryClient.removeQueries({ queryKey: groupDetailQueryKey(groupId) })
      queryClient.removeQueries({ queryKey: groupPredictionsQueryKey(groupId) })
      queryClient.removeQueries({ queryKey: groupMembersQueryKey(groupId) })
      queryClient.removeQueries({ queryKey: roundStandingsQueryKey(groupId) })
      queryClient.removeQueries({ queryKey: livePartialQueryKey(groupId) })
      queryClient.removeQueries({ queryKey: ['groups', 'join-requests', groupId] })
      void invalidateGroupsList(queryClient)
      navigate('/', { replace: true })
    } catch {
      window.alert(CONNECTION_ERROR)
    } finally {
      setLeaving(false)
    }
  }

  async function deleteGroup() {
    if (!groupId) return
    trackEvent('click_group_detail_menu_excluir')

    const ok = await confirm({
      title: 'Excluir grupo',
      message:
        'Tem certeza que deseja excluir este grupo? Ele deixará de aparecer para todos os membros.',
      confirmLabel: 'Excluir',
      danger: true,
    })
    if (!ok) return

    setDeleting(true)

    try {
      const res = await apiFetch(buildApiUrl(`/groups/${encodeURIComponent(groupId)}`), {
        method: 'DELETE',
      })

      if (!res.ok) {
        window.alert(await readApiError(res, 'Erro ao excluir grupo'))
        return
      }

      queryClient.removeQueries({ queryKey: groupDetailQueryKey(groupId) })
      queryClient.removeQueries({ queryKey: groupPredictionsQueryKey(groupId) })
      queryClient.removeQueries({ queryKey: groupMembersQueryKey(groupId) })
      queryClient.removeQueries({ queryKey: roundStandingsQueryKey(groupId) })
      queryClient.removeQueries({ queryKey: livePartialQueryKey(groupId) })
      queryClient.removeQueries({ queryKey: ['groups', 'join-requests', groupId] })
      void invalidateGroupsList(queryClient)
      navigate('/', { replace: true, state: { refreshGroups: true } })
    } catch {
      window.alert(CONNECTION_ERROR)
    } finally {
      setDeleting(false)
    }
  }

  async function rotateInvite(onRotated: (inviteCode: string) => void) {
    if (!groupId) return
    trackEvent('click_group_detail_trocar_convite')

    const ok = await confirm({
      title: 'Trocar código de convite',
      message:
        'O código e o link atuais deixam de funcionar. Quem já está no grupo continua nele. Deseja gerar um novo código?',
      confirmLabel: 'Trocar código',
      danger: true,
    })
    if (!ok) return

    setRotatingInvite(true)

    try {
      const res = await apiFetch(
        buildApiUrl(`/groups/${encodeURIComponent(groupId)}/invite/rotate`),
        {
          method: 'POST',
        },
      )
      if (!res.ok) {
        window.alert(await readApiError(res, 'Erro ao trocar o código de convite'))
        return
      }
      const body = (await res.json()) as { invite_code?: string }
      if (!body.invite_code) {
        window.alert('Erro ao trocar o código de convite')
        return
      }

      void invalidateGroupsList(queryClient)
      onRotated(body.invite_code)
    } catch {
      window.alert(CONNECTION_ERROR)
    } finally {
      setRotatingInvite(false)
    }
  }

  return {
    leaveGroup,
    leaving,
    deleteGroup,
    deleting,
    rotateInvite,
    rotatingInvite,
    confirmDialog,
  }
}
