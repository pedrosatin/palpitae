import type { Competition } from '../../../src/components/CreateGroupModal/types.ts'
import type { PodiumEntry } from '../../../src/components/GroupCard/GroupCard.tsx'
import type { Match, Prediction } from '../../../src/components/MatchCard/types.ts'
import type { JoinRequestItem } from '../../../src/components/MembersTab/JoinRequestsList.tsx'
import type { RoundStanding } from '../../../src/hooks/useRoundStandings.ts'
import type { GroupMember } from '../../../src/lib/groupMembers.ts'
import type { GroupDetail } from '../../../src/pages/GroupDetailPage/types.ts'
import type { User } from '../../../src/types.ts'

const hour = 60 * 60 * 1000

export const DEMO = {
  ownerGroupId: '00000000-0000-4000-8000-000000000001',
  memberGroupId: '00000000-0000-4000-8000-000000000002',
  finishedGroupId: '00000000-0000-4000-8000-000000000003',
  nextSeasonGroupId: '00000000-0000-4000-8000-000000000007',
  seasonInviteId: 'season-invite-1',
  inviteCode: 'ABCD-EF23',
} as const

function teamLogo(shortName: string) {
  const badge = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><path fill="#355a76" d="M4 4h32v20L20 38 4 24z"/><text x="20" y="22" text-anchor="middle" fill="white" font-family="sans-serif" font-size="11">${shortName}</text></svg>`
  return `data:image/svg+xml,${encodeURIComponent(badge)}`
}

const teams = [
  ['Flamengo', 'FLA'],
  ['Palmeiras', 'PAL'],
  ['Botafogo', 'BOT'],
  ['Fluminense', 'FLU'],
  ['Grêmio', 'GRE'],
  ['Internacional', 'INT'],
  ['Corinthians', 'COR'],
  ['São Paulo', 'SAO'],
  ['Atlético Mineiro', 'CAM'],
  ['Cruzeiro', 'CRU'],
  ['Bahia', 'BAH'],
  ['Vitória', 'VIT'],
  ['Vasco', 'VAS'],
  ['Santos', 'SAN'],
  ['Fortaleza', 'FOR'],
  ['Ceará', 'CEA'],
  ['Sport', 'SPO'],
  ['Juventude', 'JUV'],
  ['Mirassol', 'MIR'],
  ['Bragantino', 'RBB'],
]

export function demoData() {
  const now = Date.now()
  const at = (hours: number) => new Date(now + hour * hours).toISOString()
  const user: User = {
    id: 'demo-marina',
    email: 'marina@example.test',
    nickname: 'Marina',
    feature_flags: { create_group: true },
  }
  const competition: Competition = {
    id: 'brasileirao-2026',
    name: 'Brasileirão',
    slug: 'brasileirao',
    season: '2026',
    status: 'ongoing',
    has_penalty_phases: true,
  }
  const member = (
    user_id: string,
    display_name: string,
    total_points: number,
    exact_hits: number,
    role = 'member',
  ): GroupMember => ({
    user_id,
    display_name,
    total_points,
    exact_hits,
    role,
    avatar_url: null,
    joined_at: at(-480),
  })
  const members = [
    member(user.id, 'Marina', 57, 10, 'owner'),
    member('demo-rafa', 'Rafa', 51, 9),
    member('demo-bia', 'Bia', 44, 6),
  ]
  const standings: RoundStanding[] = [
    {
      user_id: members[0].user_id,
      round_points: 7,
      position_change: 1,
      streak: 4,
      exact_hits: 10,
      exact_milestone: 10,
      exact_milestones_crossed: [10],
    },
    {
      user_id: members[1].user_id,
      round_points: 4,
      position_change: -1,
      streak: 0,
      unlikely_exact: true,
    },
    { user_id: members[2].user_id, round_points: 2, position_change: 0, streak: 1 },
  ]
  const rounds = ['18', '19', '20'].map((round) =>
    Array.from({ length: 10 }, (_, index): Match => {
      const [homeName, homeShort] = teams[index * 2]
      const [awayName, awayShort] = teams[index * 2 + 1]
      const finished = round === '18'
      const live = round === '19' && index === 8
      const knockout = round === '19' && index === 9
      const start = finished
        ? -168 + index
        : live
          ? -0.25
          : round === '19'
            ? 0.5 + index
            : 168 + index
      return {
        id: `demo-${round}-${index + 1}`,
        start_time: at(start),
        status: finished ? 'finished' : live ? 'live' : 'scheduled',
        locked_at: finished || live ? at(start) : null,
        home_score: finished ? index % 3 : live ? 1 : null,
        away_score: finished ? (index + 1) % 3 : live ? 0 : null,
        phase: knockout ? 'FINAL' : 'REGULAR_SEASON',
        round,
        round_label: `Rodada ${round}`,
        group_name: null,
        home_team_id: homeShort,
        home_team_name: homeName,
        home_team_short_name: homeShort,
        home_team_logo: teamLogo(homeShort),
        away_team_id: awayShort,
        away_team_name: awayName,
        away_team_short_name: awayShort,
        away_team_logo: teamLogo(awayShort),
        ...(knockout ? { is_knockout: true, tie_role: 'single', decides_on_penalties: true } : {}),
      }
    }),
  )
  const [previous, current] = rounds
  const group: GroupDetail = {
    id: DEMO.ownerGroupId,
    name: 'Resenha da Rodada',
    competition_id: competition.id,
    competition_name: competition.name,
    competition_type: 'league',
    competition_code: 'BSA',
    competition_status: 'ongoing',
    is_admin: true,
    invite_code: null,
    created_at: at(-480),
    points_exact: 3,
    points_winner: 1,
    points_penalty: 1,
    points_classified: 0,
    predictions_visibility: 'hidden',
    double_match_enabled: true,
    member_count: members.length,
    user_position: 1,
    user_points: 57,
    exact_hits: 10,
  }
  const groups: GroupDetail[] = [
    { ...group, invite_code: 'RESENHA9', public_id: 'demo-resenha', join_requests_enabled: true },
    {
      ...group,
      id: DEMO.memberGroupId,
      name: 'Palpite de Bar',
      is_admin: false,
      points_exact: 0,
      points_penalty: 0,
      exact_hits: 0,
      user_position: 2,
      user_points: 24,
    },
    {
      ...group,
      id: DEMO.finishedGroupId,
      name: 'Bolão da Temporada Passada',
      competition_id: 'brasileirao-2026',
      competition_name: 'Brasileirão Série A',
      competition_status: 'finished',
      user_position: 2,
      next_season: {
        competition_id: 'brasileirao-2027',
        competition_name: 'Brasileirão Série A',
        season: '2027',
        successor_group_id: null,
      },
    },
  ]
  const inviteGroup: GroupDetail = {
    ...group,
    id: '00000000-0000-4000-8000-000000000004',
    name: 'Futebol de Domingo',
    is_admin: false,
    user_position: null,
    user_points: 0,
    exact_hits: 0,
  }
  const requests: JoinRequestItem[] = [
    {
      id: 'pedido-1',
      user_id: 'demo-luiza',
      display_name: 'Luiza',
      avatar_url: null,
      created_at: at(-12),
    },
    {
      id: 'pedido-2',
      user_id: 'demo-davi',
      display_name: 'Davi',
      avatar_url: null,
      created_at: at(-3),
    },
  ]
  const saved: Prediction = {
    id: 'demo-palpite-1',
    match_id: current[1].id,
    predicted_home_score: 2,
    predicted_away_score: 1,
    predicted_penalty_winner: null,
    points_awarded: 0,
    locked: 0,
    updated_at: at(-1),
  }
  const podium: PodiumEntry[] = [
    { position: 1, display: 'Rafa', points: 62, is_you: false },
    { position: 2, display: 'Marina', points: 57, is_you: true },
    { position: 3, display: 'Bia', points: 44, is_you: false },
  ]
  const periodStandings = {
    turno: { cut_round: 10, last_round: 20 },
    months: ['2026-11', '2026-10'],
    standings: {
      'turno-1': [
        { user_id: members[0].user_id, points: 33, exact_hits: 6 },
        { user_id: members[1].user_id, points: 31, exact_hits: 5 },
        { user_id: members[2].user_id, points: 24, exact_hits: 3 },
      ],
      'turno-2': [
        { user_id: members[1].user_id, points: 20, exact_hits: 4 },
        { user_id: members[0].user_id, points: 14, exact_hits: 2 },
        { user_id: members[2].user_id, points: 12, exact_hits: 1 },
      ],
      '2026-11': [
        { user_id: members[0].user_id, points: 18, exact_hits: 4 },
        { user_id: members[1].user_id, points: 16, exact_hits: 3 },
        { user_id: members[2].user_id, points: 9, exact_hits: 1 },
      ],
      '2026-10': [
        { user_id: members[2].user_id, points: 15, exact_hits: 3 },
        { user_id: members[1].user_id, points: 12, exact_hits: 2 },
        { user_id: members[0].user_id, points: 11, exact_hits: 2 },
      ],
    },
  }
  return {
    user,
    competition,
    members,
    standings,
    rounds,
    previous,
    current,
    groups,
    inviteGroup,
    requests,
    saved,
    podium: podium as PodiumEntry[] | null,
    periodStandings,
    openPickers: ['demo-rafa', 'demo-bia'],
    unlistedGroupIds: [] as string[],
    pendingSeasonInvites: [] as {
      id: string
      group_id: string
      group_name: string
      competition_id: string
      competition_name: string
      season: string
      source_group_name: string
    }[],
    at,
  }
}

export type DemoData = ReturnType<typeof demoData>
