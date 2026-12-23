import { useQuery } from '@tanstack/react-query'
import { useMemo } from 'react'
import { groupsListQueryOptions } from '../../lib/groupsList'
import { acceptsFrom } from '../../lib/predictionCopy'
import { readVisitShape } from '../../lib/visitShape'

export const IMPORT_BAR = { none: 0, link: 1, selector: 2, info: 3 } as const

export function importBarScope(groupId: string) {
  return `palpitar:${groupId}`
}

function rememberedShape(groupId: string): number | undefined {
  const value = readVisitShape(importBarScope(groupId)).importBar
  return Object.values<unknown>(IMPORT_BAR).includes(value) ? (value as number) : undefined
}

export function useGroupsListed(userId: string | undefined): boolean {
  const { data } = useQuery({ ...groupsListQueryOptions(userId), enabled: false })
  return data !== undefined
}

export function useImportBarShape(groupId: string, userId: string | undefined): number {
  const { data } = useQuery({ ...groupsListQueryOptions(userId), enabled: false })
  const shape = useMemo(() => rememberedShape(groupId), [groupId])
  const groups = data?.groups ?? []
  const group = groups.find((item) => item.id === groupId)
  if (shape === IMPORT_BAR.info || !group) return shape ?? IMPORT_BAR.none
  const target = { points_exact: group.points_exact ?? 3 }
  const hasSource = groups.some(
    (item) =>
      item.id !== groupId &&
      item.competition_id === group.competition_id &&
      acceptsFrom({ points_exact: item.points_exact ?? 3 }, target),
  )
  if (!hasSource) return IMPORT_BAR.none
  return shape ?? IMPORT_BAR.link
}
