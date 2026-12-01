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
import { DEMO, demoData } from './demoData.ts'

export { DEMO }

type MockOptions = { dataset?: 'demo'; latencyMs?: number }
type OpenOptions = MockOptions & { baseUrl?: string; path?: string }
type Scores = Pick<
  Prediction,
  'match_id' | 'predicted_home_score' | 'predicted_away_score' | 'predicted_penalty_winner'
>
type Read = () => object
type WriteResult = { json: object; status?: number }
type DemoData = ReturnType<typeof demoData>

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

  picks(DEMO.ownerGroupId).set(saved.match_id, saved)
  const memberSeed = {
    ...saved,
    id: 'demo-palpite-bar',
    match_id: current[2].id,
    predicted_home_score: 1,
    predicted_away_score: 0,
  }
  picks(DEMO.memberGroupId).set(memberSeed.match_id, memberSeed)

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
    return { predictions, default_round: previous[0].round }
  }

  return { picks, save, copy, own, memberPredictions, imported, allMatches }
}

function demoRoutes(data: DemoData) {
  const { groups, user, competition, current, previous, inviteGroup, requests, standings, at } =
    data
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
    if (competitionId === competition.id) return { matches: state.allMatches, default_round: '19' }
    return { matches: previous, default_round: '18' }
  }

  function groupList(inviteCode: string | null): GroupsListResponse {
    return {
      groups: groups.map((group) => {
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
          next_match_at: finished ? null : current[0].start_time,
          current_round_label: finished ? null : current[0].round_label,
          round_ends_at: finished ? null : current[9].start_time,
          live_matches: finished ? 0 : 1,
          podium: finished
            ? [
                { position: 1, display: 'Rafa', points: 62, is_you: false },
                { position: 2, display: 'Marina', points: 57, is_you: true },
                { position: 3, display: 'Bia', points: 44, is_you: false },
              ]
            : null,
        }
      }),
      matched_invite_group_id:
        groups.find((group) => group.invite_code === inviteCode && inviteCode)?.id ?? null,
    }
  }

  function groupPicks(groupId: string): GroupPicksResponse {
    const members = (groupMembers.get(groupId) ?? []).map(({ user_id, display_name }) => ({
      user_id,
      display: display_name,
    }))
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
      {
        match_id: current[8].id,
        user_id: 'demo-rafa',
        user_display: 'Rafa',
        predicted_home_score: 1,
        predicted_away_score: 0,
        predicted_penalty_winner: null,
        points_awarded: 0,
        penalty_points: 0,
        locked: 1,
      },
    ]
    return {
      self_user_id: user.id,
      members,
      predictions,
      open_pickers: { [current[0].id]: ['demo-rafa', 'demo-bia'] },
    }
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
      '/predictions/user': () => state.memberPredictions(groupId, params.get('user_id') ?? ''),
      '/notifications/preferences': () => preferences,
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
      routes[`${root}/round-standings`] = () => ({ round: '18', standings })
      if (group.join_requests_enabled) routes[`${root}/join-requests`] = () => ({ requests })
    }
    return routes[path]
  }

  function write(path: string, method: string, request: Request): WriteResult | undefined {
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

const datasets = { demo: demoData }

/** Instala uma API simulada com estado isolado por página. */
export async function mockApi(page: Page, { dataset = 'demo', latencyMs = 300 }: MockOptions = {}) {
  const api = demoRoutes(datasets[dataset]())
  await page.route('**/api/**', async (route) => {
    const request = route.request()
    const method = request.method()
    const { pathname, searchParams } = new URL(request.url())
    const path = pathname.slice('/api'.length)

    if (method === 'GET') {
      const read = api.read(path, searchParams)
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
  { baseUrl = 'http://localhost:5173', path = '/', ...options }: OpenOptions = {},
) {
  await mockApi(page, options)
  await page.goto(new URL(path, baseUrl).href)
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
export async function emulateNotch(page: Page, { top = 47, bottom = 34 } = {}) {
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top, bottom } })
  await page.addInitScript(
    ({ top, bottom }) => {
      document.addEventListener('DOMContentLoaded', () => {
        const fixed =
          'position:fixed;left:50%;translate:-50% 0;pointer-events:none;z-index:2147483647'
        const notch = document.createElement('div')
        notch.setAttribute('aria-hidden', 'true')
        notch.style.cssText = `${fixed};top:0;height:${top}px;width:45%;background:#000;border-radius:0 0 20px 20px`
        const indicator = document.createElement('div')
        indicator.setAttribute('aria-hidden', 'true')
        indicator.style.cssText = `${fixed};bottom:${Math.max(0, bottom / 4)}px;height:${bottom ? 5 : 0}px;width:35%;background:#fff;border-radius:8px`
        document.body.append(notch, indicator)
      })
    },
    { top, bottom },
  )
}
