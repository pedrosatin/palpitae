import { useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { buildApiUrl } from '../../config'
import { trackEvent } from '../../analytics/ga'
import { useGroupMembers, type GroupMember } from '../../hooks/useGroupMembers'
import { apiFetch } from '../../lib/api'
import { invalidateGroupMembers } from '../../lib/groupMembers'
import { groupPredictionsQueryKey } from '../../lib/groupPredictions'
import { invalidateGroupsList } from '../../lib/groupsList'
import { useConfirm } from '../ConfirmModal'
import Avatar from '../Avatar'
import Button from '../Button'
import ErrorState from '../ErrorState'
import MemberBadge from '../MemberBadge'
import JoinRequestsList, { useJoinRequests } from './JoinRequestsList'
import { MemberRow } from './MemberShells'
import MembersSkeleton from './MembersSkeleton'
import styles from './MembersTab.module.css'

interface MembersTabProps {
  groupId: string
  currentUserId: string
  canManage?: boolean
  expectedMembers?: number
  expectedRequests?: number
  onMemberRemoved?: (userId: string) => void
  onJoinRequestDecided?: (action: 'approve' | 'reject') => void
}

function invalidateAfterMembershipChange(
  queryClient: ReturnType<typeof useQueryClient>,
  groupId: string,
) {
  void queryClient.invalidateQueries({
    queryKey: groupPredictionsQueryKey(groupId),
    refetchType: 'none',
  })
  void invalidateGroupsList(queryClient)
}

function useMembers(groupId: string, onMemberRemoved?: (userId: string) => void) {
  const queryClient = useQueryClient()
  const { members, setMembers, loading, error } = useGroupMembers(groupId)
  const [removing, setRemoving] = useState<string | null>(null)
  const { confirm, confirmDialog } = useConfirm()

  async function removeMember(targetUserId: string, displayName: string) {
    trackEvent('click_members_remover')
    const ok = await confirm({
      title: 'Remover membro',
      message: `Remover "${displayName}" do grupo? A pessoa não poderá entrar de novo, nem com o convite.`,
      confirmLabel: 'Remover',
      danger: true,
    })
    if (!ok) return
    setRemoving(targetUserId)
    try {
      const url = buildApiUrl(
        `/groups/${encodeURIComponent(groupId)}/members/${encodeURIComponent(targetUserId)}`,
      )
      const res = await apiFetch(url, {
        method: 'DELETE',
      })
      if (!res.ok) {
        const body = (await res.json()) as { error?: string }
        throw new Error(body.error ?? 'Erro ao remover membro')
      }
      setMembers((prev) => prev.filter((m) => m.user_id !== targetUserId))
      invalidateAfterMembershipChange(queryClient, groupId)
      onMemberRemoved?.(targetUserId)
    } catch (e: unknown) {
      alert(e instanceof Error ? e.message : 'Erro ao remover membro')
    } finally {
      setRemoving(null)
    }
  }

  return { members, loading, error, removing, confirmDialog, removeMember }
}

interface MemberItemProps {
  member: GroupMember
  currentUserId: string
  removing: string | null
  onRemove?: (userId: string, displayName: string) => void
}

function MemberItem({ member, currentUserId, removing, onRemove }: MemberItemProps) {
  return (
    <MemberRow
      avatar={<Avatar name={member.display_name} src={member.avatar_url} />}
      info={
        <>
          <span className={styles.name} title={member.display_name}>
            {member.display_name}
          </span>
          {member.role === 'owner' && <MemberBadge variant="owner" className={styles.badge} />}
          {member.user_id === currentUserId && (
            <MemberBadge variant="self" className={styles.badge} />
          )}
        </>
      }
      action={
        onRemove &&
        member.user_id !== currentUserId &&
        member.role !== 'owner' && (
          <Button
            variant="danger"
            size="sm"
            onClick={() => onRemove(member.user_id, member.display_name)}
            disabled={removing === member.user_id}
          >
            {removing === member.user_id ? 'Removendo…' : 'Remover'}
          </Button>
        )
      }
    />
  )
}

export default function MembersTab({
  groupId,
  currentUserId,
  canManage = true,
  expectedMembers,
  expectedRequests,
  onMemberRemoved,
  onJoinRequestDecided,
}: MembersTabProps) {
  const queryClient = useQueryClient()
  const memberCountRef = useRef<HTMLParagraphElement>(null)
  const { members, loading, error, removing, confirmDialog, removeMember } = useMembers(
    groupId,
    onMemberRemoved,
  )
  const requestsPending = useJoinRequests(groupId, true, canManage).isPending

  function handleDecided(action: 'approve' | 'reject') {
    if (action === 'approve') {
      void invalidateGroupMembers(queryClient, groupId)
      invalidateAfterMembershipChange(queryClient, groupId)
    }
    onJoinRequestDecided?.(action)
  }

  if (loading || (canManage && requestsPending)) {
    return (
      <MembersSkeleton
        groupId={groupId}
        members={loading ? expectedMembers : members.length}
        requests={expectedRequests}
        canManage={canManage}
      />
    )
  }

  if (error) {
    return <ErrorState message={error} />
  }

  return (
    <div className={styles.root}>
      {canManage && <JoinRequestsList groupId={groupId} onDecided={handleDecided} emptyFocusRef={memberCountRef} />}
      <p ref={memberCountRef} tabIndex={-1} className={styles.hint}>
        {members.length} {members.length === 1 ? 'membro' : 'membros'} neste grupo
      </p>
      <ul className={styles.list}>
        {members.map((member) => (
          <MemberItem
            key={member.user_id}
            member={member}
            currentUserId={currentUserId}
            removing={removing}
            onRemove={canManage ? (userId, name) => void removeMember(userId, name) : undefined}
          />
        ))}
      </ul>
      {confirmDialog}
    </div>
  )
}
