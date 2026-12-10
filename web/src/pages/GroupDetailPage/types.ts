import { type CompetitionType } from '../../components/StandingsTab'
import { hasShape, isRecord } from '../../lib/responseShape'

import { parsePreseason, type Preseason } from '../../lib/preseason'
import { parseNextSeason, type NextSeasonInfo } from '../../lib/seasonInvites'

export type { User } from '../../types'
export type { NextSeasonInfo }

export interface GroupDetail {
  id: string
  name: string
  competition_id: string
  competition_name: string | null
  competition_type: CompetitionType | null
  competition_code: string | null
  competition_testing_notice?: boolean
  competition_status?: 'upcoming' | 'ongoing' | 'finished' | null
  preseason?: Preseason
  ranking_pending?: boolean
  next_season?: NextSeasonInfo
  is_admin: boolean
  invite_code: string | null
  public_id?: string | null
  join_requests_enabled?: boolean
  pending_join_request_count?: number
  created_at: string
  points_exact: number
  points_penalty?: number
  points_classified?: number
  points_winner: number
  predictions_visibility: string
  double_match_enabled?: boolean
  member_count: number
  user_position: number | null
  user_points: number
  exact_hits: number
}

const GROUP_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * Diz se o segmento da URL tem o formato de id de grupo (UUID). Um id manipulado,
 * como `../auth/me`, nunca chega à montagem de URL da API.
 */
export function isGroupId(value: string | undefined): value is string {
  return value !== undefined && GROUP_ID_PATTERN.test(value)
}

/**
 * Lê `{ group }` de `GET /groups/:id`. Confere identidade, nome e os números que a
 * página usa sem proteção. Corpo fora do formato devolve null.
 */
export function parseGroupDetail(body: unknown): GroupDetail | null {
  const group = isRecord(body) ? body.group : null
  const ok = hasShape(group, {
    id: 'string',
    name: 'string',
    competition_id: 'string',
    is_admin: 'boolean',
    points_exact: 'number',
    points_winner: 'number',
    member_count: 'number',
  })
  if (!ok) return null
  const detail = group as unknown as GroupDetail
  const withPreseason =
    detail.preseason === undefined
      ? detail
      : { ...detail, preseason: parsePreseason(detail.preseason) }
  const nextSeason = parseNextSeason(detail.next_season)
  return nextSeason ? { ...withPreseason, next_season: nextSeason } : withPreseason
}

const TABS = ['predictions', 'standings', 'group-picks', 'leaderboard', 'members'] as const
export type Tab = (typeof TABS)[number]
export const DEFAULT_TAB: Tab = 'predictions'

export const TAB_LABELS: Record<Tab, string> = {
  predictions: 'Palpitar',
  standings: 'Tabela',
  'group-picks': 'Grupo',
  leaderboard: 'Ranking',
  members: 'Membros',
}

export function parseTab(value: string | null): Tab {
  return TABS.includes(value as Tab) ? (value as Tab) : DEFAULT_TAB
}
