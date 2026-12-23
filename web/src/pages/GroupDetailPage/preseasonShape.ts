import { useQuery } from '@tanstack/react-query'
import { useEffect, useMemo } from 'react'
import { groupsListQueryOptions } from '../../lib/groupsList'
import { readVisitShape, writeVisitShape } from '../../lib/visitShape'
import type { GroupDetail } from './types'

function preseasonScope(groupId: string) {
  return `grupo:${groupId}`
}

export function useExpectedPreseason(groupId: string, userId: string): boolean {
  const { data } = useQuery({ ...groupsListQueryOptions(userId), enabled: false })
  const remembered = useMemo(
    () => readVisitShape(preseasonScope(groupId)).preseason === true,
    [groupId],
  )
  const listed = data?.groups.find((group) => group.id === groupId)?.preseason_pending
  return typeof listed === 'boolean' ? listed : remembered
}

export function useRememberPreseason(groupId: string | undefined, group: GroupDetail | undefined) {
  const preseason = group ? Boolean(group.preseason) : null
  useEffect(() => {
    if (groupId && preseason !== null) writeVisitShape(preseasonScope(groupId), { preseason })
  }, [groupId, preseason])
}
