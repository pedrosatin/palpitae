import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState, type RefObject } from 'react'
import { trackApproveJoinRequest } from '../../analytics/funnel'
import { trackEvent } from '../../analytics/ga'
import { buildApiUrl } from '../../config'
import { apiFetch, readApiError } from '../../lib/api'
import Avatar from '../Avatar'
import Button from '../Button'
import Collapse from '../Collapse'
import { RequestRow } from './MemberShells'
import styles from './MembersTab.module.css'

export type JoinRequestItem = {
  id: string
  user_id: string
  display_name: string
  avatar_url: string | null
  created_at: string
}

interface JoinRequestsListProps {
  groupId: string
  onDecided?: (action: 'approve' | 'reject') => void
  emptyFocusRef?: RefObject<HTMLElement | null>
}

type FocusAfterDecision = {
  index: number
  action: 'approve' | 'reject'
}

type ExitingEntry = {
  item: JoinRequestItem
  index: number
}

function joinRequestsQueryKey(groupId: string) {
  return ['groups', 'join-requests', groupId] as const
}

async function fetchJoinRequests(groupId: string, signal?: AbortSignal): Promise<JoinRequestItem[]> {
  const res = await apiFetch(
    buildApiUrl(`/groups/${encodeURIComponent(groupId)}/join-requests`),
    { signal },
  )
  if (!res.ok) throw new Error(await readApiError(res, 'Erro ao carregar pedidos'))
  const body = (await res.json()) as { requests?: JoinRequestItem[] }
  return body.requests ?? []
}

function mergeWithExiting(
  active: JoinRequestItem[],
  exiting: Map<string, ExitingEntry>,
): JoinRequestItem[] {
  if (exiting.size === 0) return active
  const activeIds = new Set(active.map((item) => item.id))
  const list = [...active]
  const entries = [...exiting.values()]
    .filter(({ item }) => !activeIds.has(item.id))
    .sort((a, b) => a.index - b.index)
  for (const { item, index } of entries) {
    const pos = Math.min(index, list.length)
    list.splice(pos, 0, item)
  }
  return list
}

export function useJoinRequests(groupId: string, refetchOnMount = true, enabled = true) {
  return useQuery({
    queryKey: joinRequestsQueryKey(groupId),
    queryFn: ({ signal }) => fetchJoinRequests(groupId, signal),
    refetchOnMount,
    enabled,
  })
}

export default function JoinRequestsList({ groupId, onDecided, emptyFocusRef }: JoinRequestsListProps) {
  const queryClient = useQueryClient()
  const query = useJoinRequests(groupId, false)
  const [busyIds, setBusyIds] = useState<ReadonlySet<string>>(() => new Set())
  const [exitingById, setExitingById] = useState<Map<string, ExitingEntry>>(() => new Map())
  const lastCountRef = useRef(0)
  const listRef = useRef<HTMLUListElement>(null)
  const [focusAfter, setFocusAfter] = useState<FocusAfterDecision | null>(null)

  const decideMutation = useMutation({
    mutationFn: async ({
      requestId,
      action,
    }: {
      requestId: string
      action: 'approve' | 'reject'
    }) => {
      const res = await apiFetch(
        buildApiUrl(
          `/groups/${encodeURIComponent(groupId)}/join-requests/${encodeURIComponent(requestId)}/${action}`,
        ),
        { method: 'POST' },
      )
      if (!res.ok) throw new Error(await readApiError(res, 'Não foi possível decidir o pedido'))
      return { requestId, action }
    },
    onSuccess: ({ requestId, action }) => {
      if (action === 'approve') trackApproveJoinRequest()
      const previous =
        queryClient.getQueryData<JoinRequestItem[]>(joinRequestsQueryKey(groupId)) ?? []
      const index = previous.findIndex((r) => r.id === requestId)
      const removed = index >= 0 ? previous[index] : undefined
      if (removed) {
        setExitingById((prev) => {
          const next = new Map(prev)
          next.set(requestId, { item: removed, index })
          return next
        })
      }
      queryClient.setQueryData<JoinRequestItem[]>(joinRequestsQueryKey(groupId), (prev) =>
        (prev ?? []).filter((r) => r.id !== requestId),
      )
      setFocusAfter({ index: Math.max(index, 0), action })
      onDecided?.(action)
    },
    onError: (e: unknown) => {
      alert(e instanceof Error ? e.message : 'Não foi possível decidir o pedido')
    },
    onSettled: (_data, _error, { requestId }) => {
      setBusyIds((prev) => {
        if (!prev.has(requestId)) return prev
        const next = new Set(prev)
        next.delete(requestId)
        return next
      })
    },
  })

  function decide(requestId: string, action: 'approve' | 'reject') {
    if (busyIds.has(requestId)) return
    trackEvent(action === 'approve' ? 'click_members_aprovar_pedido' : 'click_members_recusar_pedido')
    setBusyIds((prev) => {
      const next = new Set(prev)
      next.add(requestId)
      return next
    })
    decideMutation.mutate({ requestId, action })
  }

  function finishRowExit(requestId: string) {
    setExitingById((prev) => {
      if (!prev.has(requestId)) return prev
      const next = new Map(prev)
      next.delete(requestId)
      return next
    })
  }

  function finishSectionExit() {
    setExitingById(new Map())
  }

  const requests = query.data ?? []
  if (requests.length > 0) lastCountRef.current = requests.length

  useEffect(() => {
    if (!focusAfter) return
    const rows = [...(listRef.current?.querySelectorAll<HTMLElement>('[data-request-row]') ?? [])]
    const row = rows[Math.min(focusAfter.index, rows.length - 1)]
    const target = row?.querySelector<HTMLButtonElement>(`[data-decision="${focusAfter.action}"]`)
    if (target) target.focus()
    else emptyFocusRef?.current?.focus()
    setFocusAfter(null)
  }, [focusAfter, emptyFocusRef])

  const loading = query.isPending
  const error =
    !query.data && query.isError
      ? query.error instanceof Error
        ? query.error.message
        : 'Erro ao carregar pedidos'
      : null

  if (loading) return <p className={styles.loading}>Carregando pedidos...</p>
  if (error) return <p className={styles.hint}>{error}</p>

  const rendered = mergeWithExiting(requests, exitingById)
  const hasActive = requests.length > 0

  return (
    <Collapse open={hasActive} onExited={finishSectionExit}>
      <section className={styles.requests} data-testid="join-requests-list">
        <h3 className={styles.requestsTitle}>
          Pedidos pendentes ({hasActive ? requests.length : lastCountRef.current})
        </h3>
        <ul ref={listRef} className={styles.requestsList}>
          {rendered.map((request) => {
            const exiting = exitingById.has(request.id)
            const collapseRow = hasActive && exiting
            return (
              <li
                key={request.id}
                className={styles.requestRow}
                data-request-row={exiting ? undefined : ''}
              >
                <Collapse open={!collapseRow} onExited={() => finishRowExit(request.id)}>
                  <RequestRow
                    avatar={<Avatar name={request.display_name} src={request.avatar_url} />}
                    info={
                      <span className={styles.name} title={request.display_name}>
                        {request.display_name}
                      </span>
                    }
                    actions={
                      <>
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={busyIds.has(request.id) || exiting}
                          data-decision="reject"
                          onClick={() => decide(request.id, 'reject')}
                        >
                          Recusar
                        </Button>
                        <Button
                          size="sm"
                          disabled={busyIds.has(request.id) || exiting}
                          data-decision="approve"
                          onClick={() => decide(request.id, 'approve')}
                        >
                          Aprovar
                        </Button>
                      </>
                    }
                  />
                </Collapse>
              </li>
            )
          })}
        </ul>
      </section>
    </Collapse>
  )
}
