import { buildApiUrl } from '../config'
import { apiFetch } from './api'
import { hasShape, isRecord } from './responseShape'

export type SeasonInvite = {
  id: string
  group_id: string
  group_name: string
  competition_id: string
  competition_name: string
  season: string
  source_group_name: string
}

export type NextSeasonInfo = {
  competition_id: string
  competition_name: string
  season: string
  successor_group_id: string | null
}

export function parseNextSeason(value: unknown): NextSeasonInfo | undefined {
  if (value === undefined) return undefined
  if (
    !hasShape(value, {
      competition_id: 'string',
      competition_name: 'string',
      season: 'string',
    })
  ) {
    return undefined
  }
  const row = value as Record<string, unknown>
  return {
    competition_id: row.competition_id as string,
    competition_name: row.competition_name as string,
    season: row.season as string,
    successor_group_id:
      row.successor_group_id == null ? null : String(row.successor_group_id),
  }
}

function parseInvite(value: unknown): SeasonInvite | null {
  if (
    !hasShape(value, {
      id: 'string',
      group_id: 'string',
      group_name: 'string',
      competition_id: 'string',
      competition_name: 'string',
      season: 'string',
      source_group_name: 'string',
    })
  ) {
    return null
  }
  return value as SeasonInvite
}

export function parseSeasonInvites(body: unknown): SeasonInvite[] {
  if (!isRecord(body) || !Array.isArray(body.invites)) return []
  return body.invites.map(parseInvite).filter((invite): invite is SeasonInvite => invite !== null)
}

export async function fetchSeasonInvites(): Promise<SeasonInvite[]> {
  const response = await apiFetch(buildApiUrl('/groups/season-invites'))
  if (!response.ok) throw new Error('Não foi possível carregar os convites da próxima temporada')
  return parseSeasonInvites(await response.json())
}

export async function continueGroupSeason(groupId: string): Promise<{
  group: { id: string; name: string; competition_id: string }
  created: boolean
}> {
  const response = await apiFetch(
    buildApiUrl(`/groups/${encodeURIComponent(groupId)}/continue-season`),
    { method: 'POST' },
  )
  const body = (await response.json().catch(() => null)) as
    | { group?: { id: string; name: string; competition_id: string }; created?: boolean; error?: string }
    | null
  if (!response.ok || !body?.group?.id) {
    throw new Error(body?.error || 'Não foi possível continuar o grupo')
  }
  return { group: body.group, created: Boolean(body.created) }
}

export async function acceptSeasonInvite(inviteId: string): Promise<{ id: string; name: string }> {
  const response = await apiFetch(
    buildApiUrl(`/groups/season-invites/${encodeURIComponent(inviteId)}/accept`),
    { method: 'POST' },
  )
  const body = (await response.json().catch(() => null)) as
    | { group?: { id: string; name: string }; error?: string }
    | null
  if (!response.ok || !body?.group?.id) {
    throw new Error(body?.error || 'Não foi possível aceitar o convite')
  }
  return body.group
}

export async function ignoreSeasonInvite(inviteId: string): Promise<void> {
  const response = await apiFetch(
    buildApiUrl(`/groups/season-invites/${encodeURIComponent(inviteId)}/ignore`),
    { method: 'POST' },
  )
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null
    throw new Error(body?.error || 'Não foi possível ignorar o convite')
  }
}
