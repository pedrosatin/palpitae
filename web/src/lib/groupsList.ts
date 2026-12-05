import { queryOptions, type QueryClient } from '@tanstack/react-query'
import { buildApiUrl } from '../config'
import type { GroupWithStats } from '../components/GroupCard'
import { apiFetch } from './api'

export type GroupsListResponse = {
  groups: GroupWithStats[]
  matched_invite_group_id: string | null
}

export const GROUPS_STALE_TIME_MS = 30_000

export const groupsQueryKey = ['groups'] as const

export const groupsListQueryPrefix = ['groups', 'list'] as const

export function groupsListQueryKey(userId: string | undefined, inviteCode?: string) {
  return ['groups', 'list', userId ?? null, inviteCode ?? 'default'] as const
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isOptionalDate(value: unknown) {
  return value == null || (typeof value === 'string' && Number.isFinite(Date.parse(value)))
}

function isDeadline(value: unknown) {
  return (
    value == null ||
    (isRecord(value) &&
      typeof value.start_time === 'string' &&
      isOptionalDate(value.start_time) &&
      typeof value.round === 'string' &&
      typeof value.home_team === 'string' &&
      typeof value.away_team === 'string')
  )
}

function isPodium(value: unknown) {
  return (
    value == null ||
    (Array.isArray(value) &&
      value.every(
        (entry: unknown) =>
          isRecord(entry) &&
          typeof entry.position === 'number' &&
          typeof entry.display === 'string' &&
          typeof entry.points === 'number' &&
          typeof entry.is_you === 'boolean',
      ))
  )
}

function isGroup(value: unknown) {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.name === 'string' &&
    (value.competition_id == null || typeof value.competition_id === 'string') &&
    (value.competition_name == null || typeof value.competition_name === 'string') &&
    (value.user_position == null || typeof value.user_position === 'number') &&
    (value.user_points == null || typeof value.user_points === 'number') &&
    (value.member_count == null || typeof value.member_count === 'number') &&
    (value.pending_predictions == null || typeof value.pending_predictions === 'number') &&
    (value.live_matches == null || typeof value.live_matches === 'number') &&
    (value.current_round_label == null || typeof value.current_round_label === 'string') &&
    (value.current_round_agreement == null ||
      ['fs', 'fp', 'ms', 'mp'].some((agreement) => agreement === value.current_round_agreement)) &&
    isDeadline(value.next_deadline) &&
    isOptionalDate(value.next_match_at) &&
    isOptionalDate(value.round_ends_at) &&
    isPodium(value.podium)
  )
}

function parseGroupsList(value: unknown): GroupsListResponse {
  if (
    !isRecord(value) ||
    !Array.isArray(value.groups) ||
    !value.groups.every(isGroup) ||
    (value.matched_invite_group_id != null && typeof value.matched_invite_group_id !== 'string')
  ) {
    throw new Error('Falha ao carregar grupos')
  }
  return {
    groups: value.groups as GroupWithStats[],
    matched_invite_group_id: value.matched_invite_group_id ?? null,
  }
}

export function fetchGroupsList(inviteCode?: string): Promise<GroupsListResponse> {
  const searchParams = new URLSearchParams()
  if (inviteCode) searchParams.set('invite_code', inviteCode)
  return apiFetch(buildApiUrl('/groups', searchParams), { cache: 'no-store' }).then((res) => {
    if (!res.ok) throw new Error('Falha ao carregar grupos')
    return res.json().then(parseGroupsList)
  })
}

export function groupsListQueryOptions(userId: string | undefined, inviteCode?: string) {
  return queryOptions({
    queryKey: groupsListQueryKey(userId, inviteCode),
    staleTime: userId ? GROUPS_STALE_TIME_MS : 0,
    queryFn: () => fetchGroupsList(inviteCode),
  })
}

export function invalidateGroupsList(queryClient: QueryClient) {
  return queryClient.invalidateQueries({ queryKey: groupsListQueryPrefix, refetchType: 'none' })
}
