import type { Page, Request } from '@playwright/test'
import type { CreatedGroup } from '../../../src/components/CreateGroupModal/types.ts'
import type {
  GroupPicksResponse,
  MemberPrediction,
} from '../../../src/components/GroupPicksTab/useGroupPicksTab.ts'
import type { UserPrediction } from '../../../src/components/LeaderboardTab/types.ts'
import type { Prediction } from '../../../src/components/MatchCard/types.ts'
import type { CompetitionMatchesResponse } from '../../../src/lib/competitionMatches.ts'
import type { GroupsListResponse } from '../../../src/lib/groupsList.ts'
import type { NotificationPreferences } from '../../../src/lib/notificationPreferences.ts'
import type { ReplicateResponse } from '../../../src/lib/replicateToGroups.ts'
import type { GroupDetail } from '../../../src/pages/GroupDetailPage/types.ts'
import { DEMO, demoData, type DemoData } from './demoData.ts'
import { emptyData, oneData, worstCaseData } from './extremeData.ts'

export { DEMO }

type MockOptions = { dataset?: Dataset; latencyMs?: number; withSeasonInvite?: boolean }
type OpenOptions = MockOptions & { baseUrl?: string; path?: string }
type Scores = Pick<
  Prediction,
  'match_id' | 'predicted_home_score' | 'predicted_away_score' | 'predicted_penalty_winner'
>
type Read = () => object
type WriteResult = { json: object; status?: number }

function predictionsState(data: DemoData) {
  const { current, previous, saved, at } = data
  const allMatches = data.rounds.flat()
  const byGroup = new Map<string, Map<string, Prediction>>()
  const imported = new Set<string>()

  function picks(groupId: string) {
    let entries = byGroup.get(groupId)
    if (!entries) {
      entries = new Map()
      byGroup.set(groupId, entries)
    }
    return entries
  }

  function save(
    groupId: string,
    { match_id, predicted_home_score, predicted_away_score, predicted_penalty_winner }: Scores,
  ) {
    picks(groupId).set(match_id, {
      ...saved,
      match_id,
      predicted_home_score,
      predicted_away_score,
      predicted_penalty_winner: predicted_penalty_winner ?? null,
      id: `${groupId}/${match_id}`,
      updated_at: at(0),
    })
  }

  if (allMatches.some(({ id }) => id === saved.match_id))
    picks(DEMO.ownerGroupId).set(saved.match_id, saved)
  if (current[2])
    picks(DEMO.memberGroupId).set(current[2].id, {
      ...saved,
      id: 'demo-palpite-bar',
      match_id: current[2].id,
      predicted_home_score: 1,
      predicted_away_score: 0,
    })

  function copy(sourceId: string, targetId: string, ids: string[]) {
    const winnerOnly = data.groups.find(({ id }) => id === targetId)?.points_exact === 0
    let replaced = 0
    for (const id of ids) {
      const source = picks(sourceId).get(id)
      if (!source) continue
      const home = winnerOnly
        ? Number(source.predicted_home_score > source.predicted_away_score)
        : source.predicted_home_score
      const away = winnerOnly
        ? Number(source.predicted_away_score > source.predicted_home_score)
        : source.predicted_away_score
      const dest = picks(targetId).get(id)
      if (
        dest &&
        (dest.predicted_home_score !== home ||
          dest.predicted_away_score !== away ||
          dest.predicted_penalty_winner !== source.predicted_penalty_winner)
      )
        replaced++
      save(targetId, {
        match_id: id,
        predicted_home_score: home,
        predicted_away_score: away,
        predicted_penalty_winner: source.predicted_penalty_winner,
      })
    }
    return replaced
  }

  function own(groupId: string, matchId: string | null) {
    const import_sources = Object.fromEntries(
      [...byGroup]
        .filter(([id]) => id !== groupId)
        .map(([id, entries]) => [id, [...entries.keys()]]),
    )
    return {
      predictions: [...picks(groupId).values()].filter(
        (pick) => !matchId || pick.match_id === matchId,
      ),
      import_completed: imported.has(groupId),
      import_sources,
    }
  }

  function memberPredictions(groupId: string, userId: string) {
    const matches = groupId === DEMO.finishedGroupId ? previous : allMatches
    const predictions = matches.map((match, index): UserPrediction => {
      const locked = Boolean(match.locked_at)
      const pick = picks(groupId).get(match.id)
      const self = userId === data.user.id
      return {
        match_id: match.id,
        match_status: match.status,
        match_start_time: match.start_time,
        round: match.round,
        round_label: match.round_label,
        group_name: match.group_name,
        is_knockout: match.is_knockout ?? false,
        home_score: match.home_score,
        away_score: match.away_score,
        home_team_name: match.home_team_name,
        home_team_short_name: match.home_team_short_name,
        home_team_logo: match.home_team_logo,
        away_team_name: match.away_team_name,
        away_team_short_name: match.away_team_short_name,
        away_team_logo: match.away_team_logo,
        predicted_home_score: locked
          ? self
            ? (pick?.predicted_home_score ?? null)
            : index % 3
          : null,
        predicted_away_score: locked ? (self ? (pick?.predicted_away_score ?? null) : 1) : null,
        points_awarded:
          match.status === 'finished' ? (self ? (pick?.points_awarded ?? null) : index % 2) : null,
      }
    })
    return { predictions, default_round: previous[0]?.round ?? null }
  }

  return { picks, save, copy, own, memberPredictions, imported, allMatches }
}

function seasonEdges(group: DemoData['groups'][number], podium: DemoData['podium']) {
  return {
    podium: group.competition_status === 'finished' ? podium : null,
    preseason_pending: Boolean(group.preseason),
  }
}

function demoRoutes(data: DemoData) {
  const {
    groups,
    user,
    competition,
    current,
    previous,
    inviteGroup,
    requests,
    standings,
    periodStandings,
    at,
  } = data
  const listed = (group: GroupDetail) => !data.unlistedGroupIds.includes(group.id)
  const doubles = new Map<string, Map<string, string>>()
  const doublePicks = (groupId: string) => {
    const picks = doubles.get(groupId) ?? new Map<string, string>()
    doubles.set(groupId, picks)
    return picks
  }
  const groupMembers = new Map(
    groups.map((group) => [
      group.id,
      data.members.map((member) => ({
        ...member,
        role:
          !group.is_admin && member.user_id === user.id
            ? 'member'
            : !group.is_admin && member.user_id === 'demo-rafa'
              ? 'owner'
              : member.role,
      })),
    ]),
  )
  const state = predictionsState(data)
  let preferences: NotificationPreferences = { round_reminders: true }

  function matchList(competitionId: string | null): CompetitionMatchesResponse {
    if (competitionId === competition.id)
      return { matches: state.allMatches, default_round: current[0]?.round ?? null }
    return { matches: previous, default_round: previous[0]?.round ?? null }
  }

  function groupList(inviteCode: string | null): GroupsListResponse {
    return {
      groups: groups.filter(listed).map((group) => {
        const finished = group.competition_status === 'finished'
        const picks = state.picks(group.id)
        const missing = finished
          ? []
          : current.filter((match) => !match.locked_at && !picks.has(match.id))
        const next = missing[0]
        return {
          ...group,
          member_count: groupMembers.get(group.id)?.length ?? group.member_count,
          pending_predictions: missing.length,
          next_deadline: next
            ? {
                match_id: next.id,
                start_time: next.start_time,
                round: next.round,
                round_label: next.round_label,
                home_team: next.home_team_name,
                away_team: next.away_team_name,
              }
            : null,
          next_match_at: finished ? null : (current[0]?.start_time ?? null),
          current_round_label: finished ? null : (current[0]?.round_label ?? null),
          round_ends_at: finished ? null : (current.at(-1)?.start_time ?? null),
          live_matches: finished ? 0 : current.filter(({ status }) => status === 'live').length,
          ...seasonEdges(group, data.podium),
        }
      }),
      matched_invite_group_id:
        groups.filter(listed).find((group) => group.invite_code === inviteCode && inviteCode)?.id ??
        null,
    }
  }

  function groupPicks(groupId: string): GroupPicksResponse {
    const members = (groupMembers.get(groupId) ?? []).map(({ user_id, display_name }) => ({
      user_id,
      display: display_name,
    }))
    const finishedRoundPicks: MemberPrediction[] = previous.flatMap((match, index) => {
      const home = match.home_score ?? 0
      const away = match.away_score ?? 0
      const rafaExact = index < 3
      const marinaExact = index === 0
      return [
        {
          match_id: match.id,
          user_id: user.id,
          user_display: user.nickname ?? user.email,
          predicted_home_score: marinaExact ? home : home + 1,
          predicted_away_score: marinaExact ? away : away,
          predicted_penalty_winner: null,
          points_awarded: marinaExact ? 3 : 0,
          penalty_points: 0,
          locked: 1 as const,
        },
        {
          match_id: match.id,
          user_id: 'demo-rafa',
          user_display: members.find(({ user_id: id }) => id === 'demo-rafa')?.display ?? 'Rafa',
          predicted_home_score: rafaExact ? home : home + 1,
          predicted_away_score: rafaExact ? away : away,
          predicted_penalty_winner: null,
          points_awarded: rafaExact ? 3 : 0,
          penalty_points: 0,
          locked: 1 as const,
        },
        {
          match_id: match.id,
          user_id: 'demo-bia',
          user_display: members.find(({ user_id: id }) => id === 'demo-bia')?.display ?? 'Bia',
          predicted_home_score: home + 2,
          predicted_away_score: away + 1,
          predicted_penalty_winner: null,
          points_awarded: 0,
          penalty_points: 0,
          locked: 1 as const,
        },
      ]
    })
    const predictions: MemberPrediction[] = [
      ...[...state.picks(groupId).values()].map(
        (pick): MemberPrediction => ({
          ...pick,
          user_id: user.id,
          user_display: user.nickname ?? user.email,
          predicted_penalty_winner: pick.predicted_penalty_winner ?? null,
          penalty_points: 0,
          locked: 0,
        }),
      ),
      ...finishedRoundPicks,
      ...(current[8]
        ? [
            {
              match_id: current[8].id,
              user_id: 'demo-rafa',
              user_display:
                members.find(({ user_id }) => user_id === 'demo-rafa')?.display ?? 'Rafa',
              predicted_home_score: 1,
              predicted_away_score: 0,
              predicted_penalty_winner: null,
              points_awarded: 0,
              penalty_points: 0,
              locked: 1 as const,
            },
          ]
        : []),
    ]
    return {
      self_user_id: user.id,
      members,
      predictions,
      open_pickers: current[0] ? { [current[0].id]: data.openPickers } : {},
    }
  }

  let seasonInvites: {
    id: string
    group_id: string
    group_name: string
    competition_id: string
    competition_name: string
    season: string
    source_group_name: string
  }[] = data.pendingSeasonInvites ? [...data.pendingSeasonInvites] : []

  function ensureNextSeasonGroup() {
    if (groups.some((group) => group.id === DEMO.nextSeasonGroupId)) return
    const source = groups.find((group) => group.id === DEMO.finishedGroupId) ?? groups[0]
    groups.push({
      ...source,
      id: DEMO.nextSeasonGroupId,
      name: source.name,
      competition_id: 'brasileirao-2027',
      competition_name: 'Brasileirão Série A',
      competition_status: 'upcoming',
      preseason: { schedule_expected_on: null },
      is_admin: false,
      invite_code: null,
      public_id: 'demo-next-season',
      member_count: 1,
      user_position: null,
      user_points: 0,
      exact_hits: 0,
      next_season: undefined,
    })
    groupMembers.set(DEMO.nextSeasonGroupId, [data.members[0]])
  }

  function read(path: string, params: URLSearchParams): Read | undefined {
    const groupId = params.get('group_id') ?? ''
    const routes: Record<string, Read> = {
      '/auth/me': () => ({ user }),
      '/groups': () => groupList(params.get('invite_code')),
      '/competitions': () => ({ competitions: [competition] }),
      '/matches': () => matchList(params.get('competition_id')),
      '/predictions': () => state.own(groupId, params.get('match_id')),
      '/predictions/group': () => groupPicks(groupId),
      '/predictions/double': () => ({
        double_matches: [...doublePicks(groupId)].map(([round, match_id]) => ({
          round,
          match_id,
          locked: false,
        })),
      }),
      '/predictions/user': () => state.memberPredictions(groupId, params.get('user_id') ?? ''),
      '/notifications/preferences': () => preferences,
      '/groups/season-invites': () => ({ invites: seasonInvites }),
    }
    for (const group of groups) {
      const root = `/groups/${group.id}`
      routes[root] = () => ({
        group: {
          ...group,
          member_count: groupMembers.get(group.id)?.length ?? 0,
          pending_join_request_count: group.join_requests_enabled ? requests.length : 0,
        },
      })
      routes[`${root}/members`] = () => ({ members: groupMembers.get(group.id) ?? [] })
      routes[`${root}/round-standings`] = () => ({
        round: standings.length > 0 ? (previous[0]?.round ?? null) : null,
        standings,
      })
      routes[`${root}/period-standings`] = () => periodStandings
      routes[`${root}/live-partial`] = () => ({ status: 'none' })
      if (group.join_requests_enabled) routes[`${root}/join-requests`] = () => ({ requests })
    }
    return routes[path]
  }

  function write(path: string, method: string, request: Request): WriteResult | undefined {
    if (method === 'POST' && path === `/groups/${DEMO.finishedGroupId}/continue-season`) {
      const existing = groups.find((group) => group.id === DEMO.nextSeasonGroupId)
      if (existing) {
        return {
          json: {
            group: {
              id: existing.id,
              name: existing.name,
              competition_id: existing.competition_id,
              invite_code: existing.invite_code,
              public_id: existing.public_id,
            },
            created: false,
            invites_created: 0,
          },
        }
      }
      const source = groups.find((group) => group.id === DEMO.finishedGroupId)!
      const created = {
        ...source,
        id: DEMO.nextSeasonGroupId,
        competition_id: 'brasileirao-2027',
        competition_name: 'Brasileirão Série A',
        competition_status: 'upcoming' as const,
        preseason: { schedule_expected_on: null },
        invite_code: 'NOVA2027',
        public_id: 'demo-next-season',
        member_count: 1,
        user_position: null,
        user_points: 0,
        exact_hits: 0,
        next_season: undefined,
      }
      groups.push(created)
      groupMembers.set(DEMO.nextSeasonGroupId, [data.members[0]])
      source.next_season = {
        competition_id: 'brasileirao-2027',
        competition_name: 'Brasileirão Série A',
        season: '2027',
        successor_group_id: DEMO.nextSeasonGroupId,
      }
      seasonInvites = [
        {
          id: DEMO.seasonInviteId,
          group_id: DEMO.nextSeasonGroupId,
          group_name: created.name,
          competition_id: 'brasileirao-2027',
          competition_name: 'Brasileirão Série A',
          season: '2027',
          source_group_name: source.name,
        },
      ]
      return {
        status: 201,
        json: {
          group: {
            id: created.id,
            name: created.name,
            competition_id: created.competition_id,
            invite_code: created.invite_code,
            public_id: created.public_id,
          },
          created: true,
          invites_created: 1,
        },
      }
    }
    if (method === 'POST' && path === `/groups/season-invites/${DEMO.seasonInviteId}/accept`) {
      const invite = seasonInvites.find((row) => row.id === DEMO.seasonInviteId)
      if (!invite) return { status: 404, json: { error: 'Convite não encontrado' } }
      seasonInvites = seasonInvites.filter((row) => row.id !== DEMO.seasonInviteId)
      ensureNextSeasonGroup()
      return { json: { group: { id: invite.group_id, name: invite.group_name } } }
    }
    if (method === 'POST' && path === `/groups/season-invites/${DEMO.seasonInviteId}/ignore`) {
      seasonInvites = seasonInvites.filter((row) => row.id !== DEMO.seasonInviteId)
      return { json: { ok: true } }
    }
    const settingsPatch = path.match(/^\/groups\/([^/]+)$/)
    if (method === 'PATCH' && settingsPatch) {
      const group = groups.find(({ id }) => id === settingsPatch[1])
      if (!group) return { status: 404, json: { error: 'Grupo não encontrado' } }
      const body: Partial<Pick<GroupDetail, 'name' | 'double_match_enabled'>> =
        request.postDataJSON()
      Object.assign(group, body)
      return {
        json: {
          group: {
            id: group.id,
            ...(body.name !== undefined ? { name: group.name } : {}),
            ...(body.double_match_enabled !== undefined
              ? { double_match_enabled: group.double_match_enabled }
              : {}),
          },
        },
      }
    }
    if (path === '/predictions/double') {
      if (method === 'PUT') {
        const body: { group_id: string; match_id: string } = request.postDataJSON()
        const match = state.allMatches.find((m) => m.id === body.match_id)
        if (!match) return { status: 404, json: { error: 'Jogo não encontrado nesta competição' } }
        doublePicks(body.group_id).set(match.round, match.id)
        return { json: { ok: true, round: match.round, match_id: match.id } }
      }
      if (method === 'DELETE') {
        const params = new URL(request.url()).searchParams
        const picks = doublePicks(params.get('group_id') ?? '')
        for (const [round, id] of picks) if (id === params.get('match_id')) picks.delete(round)
        return { json: { ok: true } }
      }
    }
    switch (`${method} ${path}`) {
      case 'PUT /predictions': {
        const body: Scores & { group_id: string } = request.postDataJSON()
        state.save(body.group_id, body)
        return { json: { ok: true } }
      }
      case 'PUT /predictions/bulk': {
        const body: { group_id: string; predictions: Scores[] } = request.postDataJSON()
        for (const pick of body.predictions) state.save(body.group_id, pick)
        return {
          json: {
            ok: true,
            saved: body.predictions.map((pick) => pick.match_id),
            locked: [],
            not_found: [],
          },
        }
      }
      case 'POST /predictions/replicate': {
        const body: { source_group_id: string; target_group_ids: string[]; match_ids: string[] } =
          request.postDataJSON()
        const ids = body.match_ids.filter((id) => state.picks(body.source_group_id).has(id))
        const json: ReplicateResponse = {
          groups: body.target_group_ids.map((group_id) => ({
            group_id,
            saved: ids.length,
            replaced: state.copy(body.source_group_id, group_id, ids),
          })),
          skipped_groups: [],
          locked_matches: [],
          missing_matches: body.match_ids.filter((id) => !ids.includes(id)),
        }
        return { json }
      }
      case 'POST /predictions/import': {
        const body: { source_group_id: string; target_group_id: string; only_missing?: boolean } =
          request.postDataJSON()
        const ids = [...state.picks(body.source_group_id).keys()].filter(
          (id) => !body.only_missing || !state.picks(body.target_group_id).has(id),
        )
        state.copy(body.source_group_id, body.target_group_id, ids)
        state.imported.add(body.target_group_id)
        return { json: { ok: true, imported: ids.length, locked_skipped: 0 } }
      }
      case 'PATCH /notifications/preferences': {
        preferences = request.postDataJSON()
        return { json: preferences }
      }
      case 'POST /groups': {
        const body: Pick<
          GroupDetail,
          | 'name'
          | 'competition_id'
          | 'points_exact'
          | 'points_winner'
          | 'points_penalty'
          | 'points_classified'
          | 'predictions_visibility'
          | 'double_match_enabled'
        > = request.postDataJSON()
        const id = crypto.randomUUID()
        const invite_code = `BOLA${String(groups.length + 1).padStart(4, '0')}`
        const group = { ...body, id, invite_code, public_id: id } satisfies CreatedGroup & {
          competition_id: string
          public_id: string
        }
        groups.push({ ...inviteGroup, ...group, is_admin: true, member_count: 1 })
        groupMembers.set(id, [data.members[0]])
        return { status: 201, json: { group } }
      }
      case 'POST /groups/join': {
        const body: { invite_code: string } = request.postDataJSON()
        if (body.invite_code !== DEMO.inviteCode)
          return { status: 404, json: { error: 'Código de convite inválido' } }
        const { id, name } = inviteGroup
        if (groups.some((group) => group.id === id))
          return { status: 409, json: { error: 'Você já é membro deste grupo' } }
        groups.push(inviteGroup)
        groupMembers.set(id, groupMembers.get(DEMO.memberGroupId) ?? [])
        return { json: { group: { id, name } } }
      }
    }
    const action = path.match(/^\/groups\/([^/]+)\/join-requests\/([^/]+)\/(approve|reject)$/)
    if (method !== 'POST' || !action || action[1] !== DEMO.ownerGroupId) return
    const index = requests.findIndex(({ id }) => id === action[2])
    if (index === -1) return { status: 404, json: { error: 'Pedido não encontrado' } }
    const [decided] = requests.splice(index, 1)
    if (action[3] === 'reject') return { json: { success: true } }
    groupMembers.get(DEMO.ownerGroupId)?.push({
      user_id: decided.user_id,
      display_name: decided.display_name,
      avatar_url: decided.avatar_url,
      role: 'member',
      joined_at: at(0),
      total_points: 0,
      exact_hits: 0,
    })
    return { json: { group: { id: groups[0].id, name: groups[0].name } } }
  }

  return { read, write }
}

const datasets = {
  demo: demoData,
  'worst-case': worstCaseData,
  empty: emptyData,
  one: oneData,
} satisfies Record<string, () => DemoData>

const nodeEnv = (globalThis as { process?: { env?: Record<string, string | undefined> } })
  .process?.env

export const DEFAULT_BASE_URL = nodeEnv?.E2E_BASE_URL || 'http://localhost:5173'

type Dataset = keyof typeof datasets

const sharedReads: Record<string, Read> = {
  '/auth/passkeys': () => ({ passkeys: [] }),
}

/** Instala uma API simulada com estado isolado por página. */
export async function mockApi(
  page: Page,
  { dataset = 'demo', latencyMs = 300, withSeasonInvite = false }: MockOptions = {},
) {
  const data = datasets[dataset]()
  if (withSeasonInvite) {
    const source = data.groups.find((group) => group.id === DEMO.finishedGroupId) ?? data.groups[0]
    data.pendingSeasonInvites = [
      {
        id: DEMO.seasonInviteId,
        group_id: DEMO.nextSeasonGroupId,
        group_name: source.name,
        competition_id: 'brasileirao-2027',
        competition_name: 'Brasileirão Série A',
        season: '2027',
        source_group_name: source.name,
      },
    ]
  }
  const api = demoRoutes(data)
  await page.route('**/api/**', async (route) => {
    const request = route.request()
    const method = request.method()
    const { pathname, searchParams } = new URL(request.url())
    const path = pathname.slice('/api'.length)

    if (method === 'GET') {
      const read = api.read(path, searchParams) ?? sharedReads[path]
      if (read) return route.fulfill({ json: read() })
    } else {
      await new Promise((resolve) => setTimeout(resolve, latencyMs))
      const reply = api.write(path, method, request)
      if (reply) return route.fulfill(reply)
    }
    const error = `API simulada sem resposta para ${method} ${pathname}`
    console.error(error)
    await route.fulfill({ status: 501, json: { error } })
  })
}

/** Abre uma rota logada pelo Vite, com a API simulada na mesma origem. */
export async function openSignedIn(
  page: Page,
  { baseUrl = DEFAULT_BASE_URL, path = '/', ...options }: OpenOptions = {},
) {
  await mockApi(page, options)
  await page.goto(baseUrl ? new URL(path, baseUrl).href : path)
}

/** Força :active em um seletor CSS no Chromium, inclusive na emulação de toque. */
export async function holdPress(page: Page, selector: string, ms: number) {
  await page.locator(selector).waitFor({ state: 'attached' })
  const cdp = await page.context().newCDPSession(page)
  try {
    await cdp.send('DOM.enable')
    await cdp.send('CSS.enable')
    const { root } = await cdp.send('DOM.getDocument')
    const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector })
    await cdp.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: ['active'] })
    await new Promise((resolve) => setTimeout(resolve, ms))
    await cdp.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: [] })
  } finally {
    await cdp.detach()
  }
}

/** Emula áreas seguras no Chromium e desenha as obstruções para a gravação. */
export async function emulateNotch(
  page: Page,
  { top = 47, bottom = 34, left = 0, right = 0 } = {},
) {
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top, bottom, left, right } })
  await page.addInitScript(
    ({ top, bottom, left }) => {
      document.addEventListener('DOMContentLoaded', () => {
        const fixed = 'position:fixed;pointer-events:none;z-index:2147483647'
        const centered = `${fixed};left:50%;translate:-50% 0`
        const notch = document.createElement('div')
        notch.setAttribute('aria-hidden', 'true')
        notch.style.cssText = left
          ? `${fixed};left:0;top:50%;translate:0 -50%;width:${(left * 2) / 3}px;height:45%;background:#000;border-radius:0 20px 20px 0`
          : `${centered};top:0;height:${top}px;width:45%;background:#000;border-radius:0 0 20px 20px`
        const indicator = document.createElement('div')
        indicator.setAttribute('aria-hidden', 'true')
        indicator.style.cssText = `${centered};bottom:${Math.max(0, bottom / 4)}px;height:${bottom ? 5 : 0}px;width:35%;background:#fff;border-radius:8px`
        document.body.append(notch, indicator)
      })
    },
    { top, bottom, left },
  )
}
