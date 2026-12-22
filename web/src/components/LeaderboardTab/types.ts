import type { GroupMember } from '../../hooks/useGroupMembers'

export type Member = GroupMember

export interface UserPrediction {
  match_id: string
  predicted_home_score: number | null
  predicted_away_score: number | null
  points_awarded: number | null
  penalty_points?: number | null
  classified_points?: number | null
  multiplier?: number | null
  predicted_classified?: 'home' | 'away' | null
  match_status: string
  match_start_time: string
  home_score: number | null
  away_score: number | null
  round: string
  is_knockout?: boolean
  round_label: string
  group_name: string | null
  home_team_name: string
  home_team_short_name: string
  home_team_logo: string
  away_team_name: string
  away_team_short_name: string
  away_team_logo: string
}
