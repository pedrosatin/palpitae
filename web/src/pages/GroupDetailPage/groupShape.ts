import { useQuery } from '@tanstack/react-query'
import { useEffect, useMemo } from 'react'
import { groupsListQueryOptions } from '../../lib/groupsList'
import { isStandingsTabEligible } from '../../lib/standings'
import { readVisitShape, writeVisitShape } from '../../lib/visitShape'
import type { GroupDetail } from './types'

function groupShapeScope(groupId: string) {
  return `abas:${groupId}`
}

export function useRememberGroupShape(groupId: string | undefined, group: GroupDetail | null) {
  useEffect(() => {
    if (!groupId || !group) return
    writeVisitShape(groupShapeScope(groupId), {
      members: group.member_count,
      turno: group.competition_type === 'league',
      standings: isStandingsTabEligible(group.competition_type, group.competition_code),
      rankingPending: Boolean(group.ranking_pending),
    })
  }, [groupId, group])
}

export function useGroupShape(groupId: string, userId: string) {
  const { data } = useQuery({ ...groupsListQueryOptions(userId), enabled: false })
  const remembered = useMemo(() => readVisitShape(groupShapeScope(groupId)), [groupId])
  const listed = data?.groups.find((group) => group.id === groupId)
  const league = listed?.competition_type === 'league'
  return {
    members: listed?.member_count ?? (remembered.members as number | undefined),
    showTurno: listed?.competition_type ? league : remembered.turno !== false,
    standingsKnown: league || remembered.standings === true,
    rankingPending: remembered.rankingPending === true,
  }
}
