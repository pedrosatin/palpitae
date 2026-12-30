import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, it, expect, vi, beforeEach } from 'vitest'
import * as ga from '../../analytics/ga'
import GroupPicksTab from './GroupPicksTab'
import { makeMatch } from '../matchFixtures'
import { type Match } from '../MatchCard/types'
import { createTestQueryClient, renderWithQuery as render } from '../../test-utils'

vi.mock('../../analytics/ga', () => ({ trackEvent: vi.fn() }))
const mockTrackEvent = vi.mocked(ga.trackEvent)

interface GroupPicksResponse {
  self_user_id: string
  members: Array<{ user_id: string; display: string }>
  predictions: Array<Record<string, unknown>>
}

function mockFetch(matches: Match[], picks: GroupPicksResponse) {
  vi.spyOn(globalThis, 'fetch').mockImplementation((url) => {
    const u = url.toString()
    if (u.includes('/matches')) {
      const nowIso = new Date().toISOString()
      const roundMaxStart = new Map<string, string>()
      for (const m of matches) {
        const cur = roundMaxStart.get(m.round)
        if (!cur || m.start_time > cur) roundMaxStart.set(m.round, m.start_time)
      }
      const activeRound = [...roundMaxStart.entries()]
        .filter(([, max]) => max > nowIso)
        .sort(([, a], [, b]) => (a < b ? -1 : 1))[0]
      const chronologicalLast = matches.reduce<Match | undefined>(
        (acc, m) => (!acc || m.start_time >= acc.start_time ? m : acc),
        undefined,
      )
      const default_round = activeRound?.[0] ?? chronologicalLast?.round ?? null
      return Promise.resolve({
        ok: true,
        json: async () => ({ matches, default_round }),
      } as Response)
    }
    if (u.includes('/predictions/group')) {
      return Promise.resolve({
        ok: true,
        json: async () => picks,
      } as Response)
    }
    return Promise.reject(new Error(`Unexpected fetch: ${u}`))
  })
}

describe('GroupPicksTab', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  it('shows each member prediction for a revealed match, flagging the current user', async () => {
    const matches = [makeMatch({ id: 'm1', round: '1', status: 'scheduled' })]
    mockFetch(matches, {
      self_user_id: 'user-1',
      members: [
        { user_id: 'user-1', display: 'Pedro' },
        { user_id: 'user-2', display: 'Ana' },
      ],
      predictions: [
        {
          match_id: 'm1',
          user_id: 'user-1',
          user_display: 'Pedro',
          predicted_home_score: 2,
          predicted_away_score: 1,
          points_awarded: 0,
          locked: 0,
        },
        {
          match_id: 'm1',
          user_id: 'user-2',
          user_display: 'Ana',
          predicted_home_score: 0,
          predicted_away_score: 0,
          points_awarded: 0,
          locked: 0,
        },
      ],
    })

    render(<GroupPicksTab groupId="g1" competitionId="c1" />)

    await waitFor(() => {
      expect(screen.getByText('Pedro')).toBeInTheDocument()
    })
    expect(screen.getByText('Ana')).toBeInTheDocument()
    expect(screen.getByText('(você)')).toBeInTheDocument()
    expect(screen.getByText('Pedro').closest('li')).toHaveTextContent('2 × 1')
    expect(screen.getByText('Ana').closest('li')).toHaveTextContent('0 × 0')
  })

  it('lista os jogos em um bloco por dia, com título do dia e sem caixa por jogo', async () => {
    const day = (iso: string) => new Date(iso).toISOString()
    const matches = [
      makeMatch({
        id: 'a1',
        round: '1',
        status: 'scheduled',
        start_time: day('2099-01-10T20:00:00Z'),
      }),
      makeMatch({
        id: 'a2',
        round: '1',
        status: 'scheduled',
        start_time: day('2099-01-10T22:00:00Z'),
      }),
      makeMatch({
        id: 'b1',
        round: '1',
        status: 'scheduled',
        start_time: day('2099-01-11T20:00:00Z'),
      }),
    ]
    mockFetch(matches, {
      self_user_id: 'user-1',
      members: [{ user_id: 'user-1', display: 'Pedro' }],
      predictions: [],
    })

    render(<GroupPicksTab groupId="g1" competitionId="c1" />)

    const headings = await screen.findAllByRole('heading', { level: 3 })
    expect(headings).toHaveLength(2)
    const firstDay = headings[0].closest('section') as HTMLElement
    const secondDay = headings[1].closest('section') as HTMLElement
    expect(firstDay.querySelectorAll('img[alt]').length).toBeGreaterThan(
      secondDay.querySelectorAll('img[alt]').length,
    )
  })

  it('hides predictions for a match the user has not predicted yet', async () => {
    const matches = [makeMatch({ id: 'm2', round: '1', status: 'scheduled' })]
    mockFetch(matches, {
      self_user_id: 'user-1',
      members: [{ user_id: 'user-1', display: 'Pedro' }],
      predictions: [],
    })

    render(<GroupPicksTab groupId="g1" competitionId="c1" />)

    await waitFor(() => {
      expect(
        screen.getByText(/palpites dos outros membros aparecem quando o jogo começar/i),
      ).toBeInTheDocument()
    })
    expect(screen.queryByText('(você)')).not.toBeInTheDocument()
  })

  it('shows the penalty-winner pick for a draw in a knockout match', async () => {
    const matches = [
      makeMatch({
        id: 'm1',
        round: '1',
        status: 'scheduled',
        decides_on_penalties: true,
      }),
    ]
    mockFetch(matches, {
      self_user_id: 'user-1',
      members: [
        { user_id: 'user-1', display: 'Pedro' },
        { user_id: 'user-2', display: 'Ana' },
      ],
      predictions: [
        {
          match_id: 'm1',
          user_id: 'user-1',
          user_display: 'Pedro',
          predicted_home_score: 1,
          predicted_away_score: 1,
          predicted_penalty_winner: 'home',
          points_awarded: 0,
          penalty_points: 0,
          locked: 0,
        },
        {
          match_id: 'm1',
          user_id: 'user-2',
          user_display: 'Ana',
          predicted_home_score: 1,
          predicted_away_score: 1,
          predicted_penalty_winner: 'away',
          points_awarded: 0,
          penalty_points: 0,
          locked: 0,
        },
      ],
    })

    render(<GroupPicksTab groupId="g1" competitionId="c1" />)

    await waitFor(() => {
      expect(screen.getByText('Pedro')).toBeInTheDocument()
    })
    expect(screen.getByText('Pedro').closest('li')).toHaveTextContent('BRA')
    expect(screen.getByText('Ana').closest('li')).toHaveTextContent('ARG')
  })

  it('omits the penalty pick when the draw is not in a knockout', async () => {
    const matches = [makeMatch({ id: 'm1', round: '1', status: 'scheduled' })]
    mockFetch(matches, {
      self_user_id: 'user-1',
      members: [{ user_id: 'user-1', display: 'Pedro' }],
      predictions: [
        {
          match_id: 'm1',
          user_id: 'user-1',
          user_display: 'Pedro',
          predicted_home_score: 1,
          predicted_away_score: 1,
          predicted_penalty_winner: null,
          points_awarded: 0,
          penalty_points: 0,
          locked: 0,
        },
      ],
    })

    render(<GroupPicksTab groupId="g1" competitionId="c1" />)

    await waitFor(() => {
      expect(screen.getByText('Pedro')).toBeInTheDocument()
    })
    const li = screen.getByText('Pedro').closest('li') as HTMLElement
    expect(within(li).queryByLabelText(/pênaltis/i)).not.toBeInTheDocument()
  })

  it('folds penalty and classified bonuses into the displayed points total', async () => {
    const matches = [
      makeMatch({
        id: 'm1',
        round: '1',
        status: 'finished',
        home_score: 1,
        away_score: 1,
        decides_on_penalties: true,
      }),
    ]
    mockFetch(matches, {
      self_user_id: 'user-1',
      members: [{ user_id: 'user-1', display: 'Pedro' }],
      predictions: [
        {
          match_id: 'm1',
          user_id: 'user-1',
          user_display: 'Pedro',
          predicted_home_score: 1,
          predicted_away_score: 1,
          predicted_penalty_winner: 'home',
          points_awarded: 3,
          penalty_points: 1,
          classified_points: 2,
          predicted_classified: 'away',
          locked: 1,
        },
      ],
    })

    render(<GroupPicksTab groupId="g1" competitionId="c1" />)

    await waitFor(() => {
      expect(screen.getByText('6 pts')).toBeInTheDocument()
      expect(screen.getByText(/classificado: ARG/)).toBeInTheDocument()
    })
  })

  it('shows awarded points for a finished match', async () => {
    const matches = [
      makeMatch({
        id: 'm1',
        round: '1',
        status: 'finished',
        home_score: 2,
        away_score: 1,
      }),
    ]
    mockFetch(matches, {
      self_user_id: 'user-1',
      members: [{ user_id: 'user-1', display: 'Pedro' }],
      predictions: [
        {
          match_id: 'm1',
          user_id: 'user-1',
          user_display: 'Pedro',
          predicted_home_score: 2,
          predicted_away_score: 1,
          points_awarded: 3,
          locked: 1,
        },
      ],
    })

    render(<GroupPicksTab groupId="g1" competitionId="c1" />)

    await waitFor(() => {
      expect(screen.getByText('3 pts')).toBeInTheDocument()
    })
  })
})

describe('GroupPicksTab member list', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  const roster = [
    { user_id: 'user-1', display: 'Pedro' },
    { user_id: 'user-2', display: 'Isabelly' },
    { user_id: 'user-3', display: 'Bruno' },
    { user_id: 'user-4', display: 'Carla' },
  ]

  function pick(userId: string, display: string, extra: Record<string, unknown> = {}) {
    return {
      match_id: 'm1',
      user_id: userId,
      user_display: display,
      predicted_home_score: 1,
      predicted_away_score: 0,
      points_awarded: 0,
      locked: 1,
      ...extra,
    }
  }

  it('lists every member in a finished match, with 0 pts for members who did not predict', async () => {
    const matches = [
      makeMatch({ id: 'm1', round: '1', status: 'finished', home_score: 1, away_score: 0 }),
    ]
    mockFetch(matches, {
      self_user_id: 'user-1',
      members: roster,
      predictions: [
        pick('user-1', 'Pedro', { points_awarded: 5 }),
        pick('user-2', 'Isabelly', { points_awarded: 5 }),
      ],
    })

    render(<GroupPicksTab groupId="g1" competitionId="c1" />)

    await waitFor(() => {
      expect(screen.getAllByRole('listitem')).toHaveLength(4)
    })
    expect(screen.getByText('Pedro').closest('li')).toHaveTextContent('5 pts')
    expect(screen.getByText('Isabelly').closest('li')).toHaveTextContent('1 × 0')
    for (const name of ['Bruno', 'Carla']) {
      const li = screen.getByText(name).closest('li') as HTMLElement
      expect(within(li).getByText('sem palpite')).toBeInTheDocument()
      expect(li).toHaveTextContent('0 pts')
    }
    expect(screen.queryByText(/aparecem quando o jogo começar/i)).not.toBeInTheDocument()
  })

  it('lists every member in a live match, without points yet', async () => {
    const matches = [makeMatch({ id: 'm1', round: '1', status: 'live' })]
    mockFetch(matches, {
      self_user_id: 'user-1',
      members: roster,
      predictions: [pick('user-2', 'Isabelly')],
    })

    render(<GroupPicksTab groupId="g1" competitionId="c1" />)

    await waitFor(() => {
      expect(screen.getAllByRole('listitem')).toHaveLength(4)
    })
    expect(screen.getAllByText('sem palpite')).toHaveLength(3)
    expect(screen.getByText('Pedro').closest('li')).toHaveTextContent('(você)')
    expect(screen.queryByText(/\d+ pt/)).not.toBeInTheDocument()
  })

  it("shows only the user's own pick before kickoff in a hidden group", async () => {
    const matches = [makeMatch({ id: 'm1', round: '1', status: 'scheduled' })]
    mockFetch(matches, {
      self_user_id: 'user-1',
      members: roster,
      predictions: [pick('user-1', 'Pedro', { locked: 0 })],
    })

    render(<GroupPicksTab groupId="g1" competitionId="c1" predictionsVisibility="hidden" />)

    await waitFor(() => {
      expect(screen.getByText('Pedro')).toBeInTheDocument()
    })
    expect(screen.getAllByRole('listitem')).toHaveLength(1)
    expect(screen.queryByText('Isabelly')).not.toBeInTheDocument()
    expect(screen.queryByText('sem palpite')).not.toBeInTheDocument()
    expect(
      screen.getByText(/palpites dos outros membros aparecem quando o jogo começar/i),
    ).toBeInTheDocument()
  })

  it("shows only the user's own pick when the local clock is past kickoff but the API answered before the lock", async () => {
    const oneMinuteAgo = new Date(Date.now() - 60_000).toISOString()
    const matches = [
      makeMatch({ id: 'm1', round: '1', status: 'scheduled', start_time: oneMinuteAgo }),
    ]
    mockFetch(matches, {
      self_user_id: 'user-1',
      members: roster,
      predictions: [pick('user-1', 'Pedro', { locked: 0 })],
    })

    render(<GroupPicksTab groupId="g1" competitionId="c1" predictionsVisibility="hidden" />)

    await waitFor(() => {
      expect(screen.getByText('Pedro')).toBeInTheDocument()
    })
    expect(screen.getAllByRole('listitem')).toHaveLength(1)
    expect(screen.queryByText('Isabelly')).not.toBeInTheDocument()
    expect(screen.queryByText('sem palpite')).not.toBeInTheDocument()
    expect(screen.queryByText(/aparecem quando o jogo começar/i)).not.toBeInTheDocument()
  })

  it('lists every member when the API already locked the picks but the local clock is behind', async () => {
    const matches = [makeMatch({ id: 'm1', round: '1', status: 'scheduled' })]
    mockFetch(matches, {
      self_user_id: 'user-1',
      members: roster,
      predictions: [pick('user-2', 'Isabelly', { locked: 1 })],
    })

    render(<GroupPicksTab groupId="g1" competitionId="c1" predictionsVisibility="hidden" />)

    await waitFor(() => {
      expect(screen.getAllByRole('listitem')).toHaveLength(4)
    })
    expect(screen.getByText('Isabelly').closest('li')).toHaveTextContent('1 × 0')
    expect(screen.getAllByText('sem palpite')).toHaveLength(3)
    expect(screen.queryByText(/aparecem quando o jogo começar/i)).not.toBeInTheDocument()
  })

  it('lists every member before kickoff in an always-visible group', async () => {
    const matches = [makeMatch({ id: 'm1', round: '1', status: 'scheduled' })]
    mockFetch(matches, {
      self_user_id: 'user-1',
      members: roster,
      predictions: [pick('user-2', 'Isabelly', { locked: 0 })],
    })

    render(<GroupPicksTab groupId="g1" competitionId="c1" predictionsVisibility="public" />)

    await waitFor(() => {
      expect(screen.getAllByRole('listitem')).toHaveLength(4)
    })
    expect(screen.getByText('Isabelly').closest('li')).toHaveTextContent('1 × 0')
    expect(screen.getAllByText('sem palpite')).toHaveLength(3)
    expect(screen.queryByText(/aparecem quando o jogo começar/i)).not.toBeInTheDocument()
  })
})

describe('GroupPicksTab quem já palpitou', () => {
  const NOW = '2026-11-10T12:00:00.000Z'
  const KICKOFF = '2026-11-14T21:30:00.000Z'

  const roster = [
    { user_id: 'user-1', display: 'Pedro' },
    { user_id: 'user-2', display: 'Ana Lima' },
    { user_id: 'user-3', display: 'Bruno' },
    { user_id: 'user-4', display: 'Carla' },
  ]

  function ownPick(extra: Record<string, unknown> = {}) {
    return {
      match_id: 'm1',
      user_id: 'user-1',
      user_display: 'Pedro',
      predicted_home_score: 2,
      predicted_away_score: 1,
      points_awarded: 0,
      locked: 0,
      ...extra,
    }
  }

  function renderHidden(
    pickers: Record<string, string[]> | undefined,
    predictions: Array<Record<string, unknown>> = [ownPick()],
    matches: Match[] = [makeMatch({ id: 'm1', round: '35', start_time: KICKOFF })],
  ) {
    mockFetch(matches, {
      self_user_id: 'user-1',
      members: roster,
      predictions,
      ...(pickers ? { open_pickers: pickers } : {}),
    } as GroupPicksResponse)
    render(
      <GroupPicksTab
        groupId="g1"
        competitionId="c1"
        groupName="Realidade do BR"
        predictionsVisibility="hidden"
      />,
    )
  }

  beforeEach(() => {
    vi.restoreAllMocks()
    mockTrackEvent.mockClear()
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(NOW))
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('mostra data, horário e contagem no jogo aberto, sem placar de outro membro', async () => {
    renderHidden({ m1: ['user-1', 'user-2'] })

    expect(await screen.findByText('18:30')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Sábado, 14/11' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /2 de 4 palpitaram/ })).toBeInTheDocument()
    expect(screen.getAllByRole('listitem')).toHaveLength(1)
    expect(screen.getByText('Pedro').closest('li')).toHaveTextContent('2 × 1')
  })

  it('identifica quem palpitou pelas iniciais e abre os nomes no toque', async () => {
    renderHidden({ m1: ['user-1', 'user-2'] })

    const toggle = await screen.findByRole('button', { name: /2 de 4 palpitaram/ })
    expect(screen.getByText('AL')).toHaveAttribute('title', 'Ana Lima')
    expect(screen.getByText('PE')).toBeInTheDocument()
    expect(screen.queryByText('você e Ana Lima')).not.toBeInTheDocument()

    await userEvent.click(toggle)

    expect(screen.getByText('você e Ana Lima')).toBeInTheDocument()
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(mockTrackEvent).toHaveBeenCalledWith('click_group_picks_ver_quem_palpitou', {
      open: true,
    })
  })

  it('mostra o aviso de palpites ocultos uma vez por rodada', async () => {
    renderHidden(
      {},
      [],
      [
        makeMatch({ id: 'm1', round: '35', start_time: KICKOFF }),
        makeMatch({ id: 'm2', round: '35', start_time: KICKOFF }),
        makeMatch({ id: 'm3', round: '35', start_time: KICKOFF }),
      ],
    )

    expect(await screen.findAllByText(/aparecem quando o jogo começar/i)).toHaveLength(1)
  })

  it('lista quem falta e monta a mensagem do WhatsApp', async () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null)
    renderHidden({ m1: ['user-1', 'user-2'] })

    expect(await screen.findByText('Faltam palpitar: Bruno e Carla')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Lembrar no WhatsApp' }))

    const text = new URL(open.mock.calls[0][0] as string).searchParams.get('text') as string
    expect(text).toBe(
      'Rodada 35 do bolão "Realidade do BR". Bruno e Carla ainda não palpitaram. ' +
        `O próximo prazo é sáb, 14/11 às 18:30. ${window.location.origin}/grupos/g1?rodada=35`,
    )
    expect(text).not.toMatch(/[—–]/)
    expect(mockTrackEvent).toHaveBeenCalledWith('click_group_picks_lembrete_whatsapp')
  })

  it('mostra o estado completo quando todo mundo palpitou', async () => {
    renderHidden({ m1: ['user-1', 'user-2', 'user-3', 'user-4'] })

    expect(await screen.findByText(/Todo mundo palpitou/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Lembrar no WhatsApp' })).not.toBeInTheDocument()
  })

  it('mostra o lembrete para quem também não palpitou', async () => {
    renderHidden({ m1: ['user-2', 'user-3'] }, [])

    expect(await screen.findByText('Faltam palpitar: Carla e você')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Lembrar no WhatsApp' })).toBeInTheDocument()
  })

  it('esconde o lembrete quando só falta quem está vendo', async () => {
    renderHidden({ m1: ['user-2', 'user-3', 'user-4'] }, [])

    expect(await screen.findByText('Só falta você palpitar')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Lembrar no WhatsApp' })).not.toBeInTheDocument()
  })

  it('não afirma quem palpitou quando a API não traz open_pickers', async () => {
    renderHidden(undefined)

    expect(await screen.findByText('18:30')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Sábado, 14/11' })).toBeInTheDocument()
    expect(screen.queryByText(/palpitaram/)).not.toBeInTheDocument()
    expect(screen.queryByText(/Faltam palpitar|Todo mundo palpitou/)).not.toBeInTheDocument()
  })

  it('junta num só bloco os jogos do mesmo dia que a API manda separados por grupo', async () => {
    const at = (iso: string) => new Date(iso).toISOString()
    const game = (id: string, group: string, iso: string) =>
      makeMatch({ id, round: '1', status: 'scheduled', group_name: group, start_time: at(iso) })
    mockFetch(
      [
        game('a10', 'A', '2099-01-10T20:00:00Z'),
        game('a11', 'A', '2099-01-11T20:00:00Z'),
        game('b10', 'B', '2099-01-10T22:00:00Z'),
        game('b11', 'B', '2099-01-11T22:00:00Z'),
      ],
      {
        self_user_id: 'user-1',
        members: [{ user_id: 'user-1', display: 'Pedro' }],
        predictions: [],
      },
    )

    render(<GroupPicksTab groupId="g1" competitionId="c1" />)

    const headings = await screen.findAllByRole('heading', { level: 3 })
    expect(headings).toHaveLength(2)
  })

  it('agrupa o jogo adiado sob "Data a definir" e o tira do resumo', async () => {
    renderHidden(
      { m1: ['user-1', 'user-2', 'user-3', 'user-4'], m2: ['user-1'] },
      [],
      [
        makeMatch({ id: 'm1', round: '35', start_time: KICKOFF }),
        makeMatch({ id: 'm2', round: '35', start_time: '2026-10-01T21:30:00.000Z', postponed: 1 }),
      ],
    )

    expect(await screen.findByText('Data a definir')).toBeInTheDocument()
    expect(screen.getByText('1 de 4 palpitou', { exact: false })).toBeInTheDocument()
    expect(screen.getByText(/Todo mundo palpitou/)).toBeInTheDocument()
  })

  it('mantém a lista de palpites em jogo iniciado, sem data nem contagem', async () => {
    const started = '2026-11-10T11:00:00.000Z'
    renderHidden(
      {},
      [ownPick({ locked: 1 })],
      [makeMatch({ id: 'm1', round: '35', status: 'live', start_time: started })],
    )

    expect(await screen.findAllByRole('listitem')).toHaveLength(4)
    expect(screen.getAllByText('sem palpite')).toHaveLength(3)
    expect(screen.queryByText(/palpitaram/)).not.toBeInTheDocument()
    expect(screen.queryByText(/Faltam palpitar/)).not.toBeInTheDocument()
  })

  it('trata o jogo como iniciado quando o relógio local passou do início sem prova do servidor', async () => {
    const started = '2026-11-10T11:59:00.000Z'
    renderHidden(
      { m1: ['user-1'] },
      [ownPick()],
      [makeMatch({ id: 'm1', round: '35', start_time: started })],
    )

    await screen.findByText('Pedro')
    expect(screen.getAllByRole('listitem')).toHaveLength(1)
    expect(screen.queryByText('sem palpite')).not.toBeInTheDocument()
    expect(screen.queryByText(/palpitou|palpitaram/)).not.toBeInTheDocument()
    expect(screen.queryByText(/aparecem quando o jogo começar/i)).not.toBeInTheDocument()
  })

  it('trata o jogo como travado quando o servidor confirma, mesmo com o relógio atrasado', async () => {
    renderHidden({}, [ownPick({ locked: 1 })])

    expect(await screen.findAllByRole('listitem')).toHaveLength(4)
    expect(screen.queryByText(/palpitaram/)).not.toBeInTheDocument()
    expect(screen.queryByText(/Faltam palpitar/)).not.toBeInTheDocument()
  })

  it('no grupo "Sempre visível" mantém a lista e mostra a contagem sem iniciais', async () => {
    mockFetch([makeMatch({ id: 'm1', round: '35', start_time: KICKOFF })], {
      self_user_id: 'user-1',
      members: roster,
      predictions: [ownPick()],
      open_pickers: { m1: ['user-1'] },
    } as GroupPicksResponse)
    render(
      <GroupPicksTab
        groupId="g1"
        competitionId="c1"
        groupName="Realidade do BR"
        predictionsVisibility="public"
      />,
    )

    expect(await screen.findByText('1 de 4 palpitou')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /de 4 palpit/ })).not.toBeInTheDocument()
    expect(screen.getAllByRole('listitem')).toHaveLength(4)
    expect(screen.getByText('Pedro').closest('li')).toHaveTextContent('2 × 1')
    expect(screen.queryByText(/aparecem quando o jogo começar/i)).not.toBeInTheDocument()
  })
})

describe('GroupPicksTab – analytics', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    mockTrackEvent.mockClear()
  })

  function twoRounds() {
    return {
      matches: [
        makeMatch({ id: 'm1', round: '1', status: 'scheduled' }),
        makeMatch({ id: 'm2', round: '2', status: 'scheduled' }),
      ],
      picks: {
        self_user_id: 'user-1',
        members: [{ user_id: 'user-1', display: 'Pedro' }],
        predictions: [],
      },
    }
  }

  it('fires click_group_picks_proxima_rodada when Próxima is clicked', async () => {
    const { matches, picks } = twoRounds()
    mockFetch(matches, picks)
    render(<GroupPicksTab groupId="g1" competitionId="c1" />)

    await waitFor(() => {
      expect((screen.getByRole('combobox') as HTMLSelectElement).value).toBe('1')
    })
    await userEvent.click(screen.getByRole('button', { name: /Próxima rodada/i }))
    expect(mockTrackEvent).toHaveBeenCalledWith('click_group_picks_proxima_rodada', { round: '2' })
  })

  it('fires click_group_picks_rodada_anterior when Anterior is clicked', async () => {
    const { matches, picks } = twoRounds()
    mockFetch(matches, picks)
    render(<GroupPicksTab groupId="g1" competitionId="c1" />)

    await waitFor(() => {
      expect((screen.getByRole('combobox') as HTMLSelectElement).value).toBe('1')
    })
    await userEvent.click(screen.getByRole('button', { name: /Próxima rodada/i }))
    mockTrackEvent.mockClear()
    await userEvent.click(screen.getByRole('button', { name: /Rodada anterior/i }))
    expect(mockTrackEvent).toHaveBeenCalledWith('click_group_picks_rodada_anterior', {
      round: '1',
    })
  })

  it('fires change_group_picks_rodada when the round select is changed', async () => {
    const { matches, picks } = twoRounds()
    mockFetch(matches, picks)
    render(<GroupPicksTab groupId="g1" competitionId="c1" />)

    await waitFor(() => screen.getByRole('combobox'))
    await userEvent.selectOptions(screen.getByRole('combobox'), 'Rodada 2')
    expect(mockTrackEvent).toHaveBeenCalledWith('change_group_picks_rodada', {
      round: '2',
    })
  })
})

describe('GroupPicksTab – jogo que começa com a aba aberta', () => {
  const KICKOFF = '2026-11-14T21:30:00.000Z'
  const roster = [
    { user_id: 'user-1', display: 'Pedro' },
    { user_id: 'user-2', display: 'Ana Lima' },
  ]

  function pick(userId: string, display: string, locked: 0 | 1) {
    return {
      match_id: 'm1',
      user_id: userId,
      user_display: display,
      predicted_home_score: userId === 'user-1' ? 2 : 0,
      predicted_away_score: userId === 'user-1' ? 1 : 3,
      points_awarded: 0,
      locked,
    }
  }

  function mockServer(serverDelayMs = 0) {
    return vi.spyOn(globalThis, 'fetch').mockImplementation((url) => {
      const u = url.toString()
      if (u.includes('/matches')) {
        return Promise.resolve({
          ok: true,
          json: async () => ({
            matches: [makeMatch({ id: 'm1', round: '35', start_time: KICKOFF })],
            default_round: '35',
          }),
        } as Response)
      }
      const locked = Date.now() - serverDelayMs >= Date.parse(KICKOFF)
      return Promise.resolve({
        ok: true,
        json: async () =>
          locked
            ? {
                self_user_id: 'user-1',
                members: roster,
                predictions: [pick('user-1', 'Pedro', 1), pick('user-2', 'Ana Lima', 1)],
                open_pickers: {},
              }
            : {
                self_user_id: 'user-1',
                members: roster,
                predictions: [pick('user-1', 'Pedro', 0)],
                open_pickers: { m1: ['user-1', 'user-2'] },
              },
      } as Response)
    })
  }

  const picksCalls = (fetchSpy: ReturnType<typeof mockServer>) =>
    fetchSpy.mock.calls.filter(([url]) => url.toString().includes('/predictions/group')).length

  function renderTab(predictionsVisibility = 'hidden') {
    render(
      <GroupPicksTab
        groupId="g1"
        competitionId="c1"
        predictionsVisibility={predictionsVisibility}
      />,
    )
  }
  const renderHidden = () => renderTab()

  beforeEach(() => {
    vi.restoreAllMocks()
    vi.useFakeTimers({ shouldAdvanceTime: true })
    vi.setSystemTime(new Date('2026-11-14T21:29:50.000Z'))
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('mostra os palpites dos outros no início do jogo, sem recarregar', async () => {
    mockServer()
    renderHidden()
    expect(await screen.findByText('Pedro')).toBeInTheDocument()
    expect(screen.queryByText('Ana Lima')).not.toBeInTheDocument()

    await act(() => vi.advanceTimersByTimeAsync(10_000))

    expect(await screen.findByText('Ana Lima')).toBeInTheDocument()
    expect(screen.getByText('Ana Lima').closest('li')).toHaveTextContent('0 × 3')
  })

  it('não busca nem mostra os palpites dos outros antes do horário', async () => {
    const fetchSpy = mockServer()
    renderHidden()
    expect(await screen.findByText('Pedro')).toBeInTheDocument()

    await act(() => vi.advanceTimersByTimeAsync(9_000))

    expect(picksCalls(fetchSpy)).toBe(1)
    expect(screen.queryByText('Ana Lima')).not.toBeInTheDocument()
    expect(screen.getAllByRole('listitem')).toHaveLength(1)
  })

  it('busca de novo no tique seguinte quando a API ainda não travou o jogo', async () => {
    const fetchSpy = mockServer(5_000)
    renderHidden()
    expect(await screen.findByText('Pedro')).toBeInTheDocument()

    await act(() => vi.advanceTimersByTimeAsync(10_000))
    await waitFor(() => expect(picksCalls(fetchSpy)).toBe(2))
    expect(screen.queryByText('Ana Lima')).not.toBeInTheDocument()

    await act(() => vi.advanceTimersByTimeAsync(30_000))

    expect(await screen.findByText('Ana Lima')).toBeInTheDocument()
  })

  it('busca ao voltar de segundo plano mais de 5 minutos depois do início', async () => {
    const fetchSpy = mockServer()
    renderHidden()
    expect(await screen.findByText('Pedro')).toBeInTheDocument()

    vi.setSystemTime(Date.parse(KICKOFF) + 6 * 60_000)
    await act(() => vi.advanceTimersByTimeAsync(10_000))

    expect(await screen.findByText('Ana Lima')).toBeInTheDocument()
    expect(picksCalls(fetchSpy)).toBe(2)
  })

  it('no grupo "Sempre visível" não busca de novo no início', async () => {
    const fetchSpy = mockServer(10 * 60_000)
    renderTab('public')
    expect(await screen.findByText('Pedro')).toBeInTheDocument()

    await act(() => vi.advanceTimersByTimeAsync(40_000))

    expect(picksCalls(fetchSpy)).toBe(1)
  })
})

describe('GroupPicksTab resultado pendente', () => {
  const fourHoursAgo = new Date(Date.now() - 4 * 3_600_000).toISOString()
  const emptyPicks = {
    self_user_id: 'user-1',
    members: [{ user_id: 'user-1', display: 'Pedro' }],
    predictions: [] as Array<Record<string, unknown>>,
  }

  beforeEach(() => {
    vi.restoreAllMocks()
  })

  it('mostra o selo quando o jogo passou do limiar sem placar', async () => {
    mockFetch(
      [makeMatch({ id: 'm1', round: '1', status: 'scheduled', start_time: fourHoursAgo, postponed: 0 })],
      emptyPicks,
    )
    render(<GroupPicksTab groupId="g1" competitionId="c1" />)
    expect(await screen.findByText(/resultado pendente/i)).toBeInTheDocument()
  })

  it('não mostra o selo em jogo adiado conhecido', async () => {
    mockFetch(
      [makeMatch({ id: 'm1', round: '1', status: 'scheduled', start_time: fourHoursAgo, postponed: 1 })],
      emptyPicks,
    )
    render(<GroupPicksTab groupId="g1" competitionId="c1" />)
    await waitFor(() => {
      expect(screen.getByText(/data a definir/i)).toBeInTheDocument()
    })
    expect(screen.queryByText(/resultado pendente/i)).not.toBeInTheDocument()
  })

  it('não mostra o selo em jogo encerrado com placar', async () => {
    mockFetch(
      [
        makeMatch({
          id: 'm1',
          round: '1',
          status: 'finished',
          start_time: fourHoursAgo,
          home_score: 2,
          away_score: 1,
        }),
      ],
      emptyPicks,
    )
    render(<GroupPicksTab groupId="g1" competitionId="c1" />)
    await waitFor(() => {
      expect(screen.getByText(/2\s*×\s*1/)).toBeInTheDocument()
    })
    expect(screen.queryByText(/resultado pendente/i)).not.toBeInTheDocument()
  })

  it('mostra o selo com placar incompleto ao vivo além do limiar', async () => {
    mockFetch(
      [
        makeMatch({
          id: 'm1',
          round: '1',
          status: 'live',
          start_time: fourHoursAgo,
          postponed: 0,
          home_score: null,
          away_score: null,
        }),
      ],
      emptyPicks,
    )
    render(<GroupPicksTab groupId="g1" competitionId="c1" />)
    expect(await screen.findByText(/resultado pendente/i)).toBeInTheDocument()
  })
})

describe('GroupPicksTab – busca por rodada, compatibilidade e retry', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  function parseFetchUrl(input: RequestInfo | URL): URL {
    const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    return new URL(raw, 'http://localhost')
  }

  const twoRoundsMatches = [
    makeMatch({
      id: 'm-r1',
      round: '1',
      round_label: 'Rodada 1',
      status: 'finished',
      start_time: '2024-05-01T18:00:00Z',
      home_score: 2,
      away_score: 1,
    }),
    makeMatch({
      id: 'm-r2',
      round: '2',
      round_label: 'Rodada 2',
      status: 'scheduled',
      start_time: '2099-05-08T18:00:00Z',
    }),
  ]

  const roster = [
    { user_id: 'user-1', display: 'Pedro' },
    { user_id: 'user-2', display: 'Ana' },
  ]

  const round1Pick = {
    match_id: 'm-r1',
    user_id: 'user-1',
    user_display: 'Pedro',
    predicted_home_score: 5,
    predicted_away_score: 0,
    points_awarded: 1,
    locked: 1,
  }

  const round2Pick = {
    match_id: 'm-r2',
    user_id: 'user-1',
    user_display: 'Pedro',
    predicted_home_score: 4,
    predicted_away_score: 3,
    points_awarded: 0,
    locked: 0,
  }

  it('busca round=default em paralelo no carregamento frio e reaproveita cache ao voltar', async () => {
    const requestedRounds: Array<string | null> = []
    vi.spyOn(globalThis, 'fetch').mockImplementation((url) => {
      const parsed = parseFetchUrl(url)
      if (parsed.pathname.endsWith('/matches')) {
        return Promise.resolve({
          ok: true,
          json: async () => ({ matches: twoRoundsMatches, default_round: '2' }),
        } as Response)
      }
      if (parsed.pathname.endsWith('/predictions/group')) {
        const round = parsed.searchParams.get('round')
        requestedRounds.push(round)
        const resolved = round === 'default' ? '2' : round
        return Promise.resolve({
          ok: true,
          json: async () => ({
            self_user_id: 'user-1',
            round: resolved,
            members: roster,
            predictions: resolved === '1' ? [round1Pick] : [round2Pick],
            open_pickers: resolved === '2' ? { 'm-r2': ['user-1'] } : {},
          }),
        } as Response)
      }
      return Promise.reject(new Error(`Unexpected fetch: ${parsed}`))
    })

    render(<GroupPicksTab groupId="g1" competitionId="c1" predictionsVisibility="public" />)
    expect(await screen.findByText(/4\s*×\s*3/)).toBeInTheDocument()
    expect(requestedRounds).toEqual(['default'])

    await userEvent.selectOptions(screen.getByRole('combobox'), 'Rodada 1')
    expect(await screen.findByText(/5\s*×\s*0/)).toBeInTheDocument()
    expect(requestedRounds).toEqual(['default', '1'])

    await userEvent.selectOptions(screen.getByRole('combobox'), 'Rodada 2')
    expect(await screen.findByText(/4\s*×\s*3/)).toBeInTheDocument()
    expect(requestedRounds).toEqual(['default', '1'])
  })

  it('corrige divergência se round=default voltar rodada diferente de default_round', async () => {
    const requestedRounds: Array<string | null> = []
    vi.spyOn(globalThis, 'fetch').mockImplementation((url) => {
      const parsed = parseFetchUrl(url)
      if (parsed.pathname.endsWith('/matches')) {
        return Promise.resolve({
          ok: true,
          json: async () => ({ matches: twoRoundsMatches, default_round: '2' }),
        } as Response)
      }
      if (parsed.pathname.endsWith('/predictions/group')) {
        const round = parsed.searchParams.get('round')
        requestedRounds.push(round)
        if (round === 'default') {
          return Promise.resolve({
            ok: true,
            json: async () => ({
              self_user_id: 'user-1',
              round: '1',
              members: roster,
              predictions: [round1Pick],
              open_pickers: {},
            }),
          } as Response)
        }
        return Promise.resolve({
          ok: true,
          json: async () => ({
            self_user_id: 'user-1',
            round: '2',
            members: roster,
            predictions: [round2Pick],
            open_pickers: {},
          }),
        } as Response)
      }
      return Promise.reject(new Error(`Unexpected fetch: ${parsed}`))
    })

    render(<GroupPicksTab groupId="g1" competitionId="c1" predictionsVisibility="public" />)
    expect(await screen.findByText(/4\s*×\s*3/)).toBeInTheDocument()
    expect(requestedRounds).toEqual(['default', '2'])
  })

  it('funciona em mixed-deploy contra API antiga sem refazer busca ao trocar de rodada', async () => {
    const requestedRounds: Array<string | null> = []
    vi.spyOn(globalThis, 'fetch').mockImplementation((url) => {
      const parsed = parseFetchUrl(url)
      if (parsed.pathname.endsWith('/matches')) {
        return Promise.resolve({
          ok: true,
          json: async () => ({ matches: twoRoundsMatches, default_round: '2' }),
        } as Response)
      }
      if (parsed.pathname.endsWith('/predictions/group')) {
        requestedRounds.push(parsed.searchParams.get('round'))
        return Promise.resolve({
          ok: true,
          json: async () => ({
            self_user_id: 'user-1',
            members: roster,
            predictions: [round1Pick, round2Pick],
            open_pickers: { 'm-r2': ['user-1'] },
          }),
        } as Response)
      }
      return Promise.reject(new Error(`Unexpected fetch: ${parsed}`))
    })

    render(<GroupPicksTab groupId="g1" competitionId="c1" predictionsVisibility="public" />)
    expect(await screen.findByText(/4\s*×\s*3/)).toBeInTheDocument()
    expect(requestedRounds).toEqual(['default'])

    await userEvent.selectOptions(screen.getByRole('combobox'), 'Rodada 1')
    expect(await screen.findByText(/5\s*×\s*0/)).toBeInTheDocument()
    expect(requestedRounds).toEqual(['default'])
  })

  it('fixa a rodada inicial após a primeira carga e pede a rodada fixa no reveal pós-kickoff', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      const kickoff = '2026-11-14T21:30:00.000Z'
      vi.setSystemTime(new Date('2026-11-14T21:29:50.000Z'))
      const matches = [
        makeMatch({ id: 'm-r1', round: '1', round_label: 'Rodada 1', start_time: kickoff }),
        makeMatch({
          id: 'm-r2',
          round: '2',
          round_label: 'Rodada 2',
          start_time: '2026-11-21T21:30:00.000Z',
        }),
      ]
      const requestedRounds: Array<string | null> = []
      vi.spyOn(globalThis, 'fetch').mockImplementation((url) => {
        const parsed = parseFetchUrl(url)
        if (parsed.pathname.endsWith('/matches')) {
          return Promise.resolve({
            ok: true,
            json: async () => ({ matches, default_round: '1' }),
          } as Response)
        }
        if (parsed.pathname.endsWith('/predictions/group')) {
          const round = parsed.searchParams.get('round')
          requestedRounds.push(round)
          const locked = Date.now() >= Date.parse(kickoff)
          return Promise.resolve({
            ok: true,
            json: async () => ({
              self_user_id: 'user-1',
              round: round === 'default' ? '1' : round,
              members: roster,
              predictions: locked
                ? [
                    { ...round1Pick, locked: 1 },
                    {
                      ...round1Pick,
                      user_id: 'user-2',
                      user_display: 'Ana',
                      predicted_home_score: 0,
                      predicted_away_score: 3,
                      locked: 1,
                    },
                  ]
                : [{ ...round1Pick, locked: 0 }],
              open_pickers: locked ? {} : { 'm-r1': ['user-1', 'user-2'] },
            }),
          } as Response)
        }
        return Promise.reject(new Error(`Unexpected fetch: ${parsed}`))
      })

      render(<GroupPicksTab groupId="g1" competitionId="c1" predictionsVisibility="hidden" />)
      expect(await screen.findByText(/5\s*×\s*0/)).toBeInTheDocument()
      expect(requestedRounds).toEqual(['default'])

      await act(() => vi.advanceTimersByTimeAsync(10_000))
      expect(await screen.findByText(/0\s*×\s*3/)).toBeInTheDocument()
      expect(screen.getByRole('combobox')).toHaveValue('1')
      expect(requestedRounds).toEqual(['default', '1'])
    } finally {
      vi.useRealTimers()
    }
  })

  it('mantém os palpites exibidos após GC de 16 min ocioso e queda de rede, com 1 busca', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      const requestedRounds: Array<string | null> = []
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation((url) => {
        const parsed = parseFetchUrl(url)
        if (parsed.pathname.endsWith('/matches')) {
          return Promise.resolve({
            ok: true,
            json: async () => ({ matches: twoRoundsMatches, default_round: '2' }),
          } as Response)
        }
        const round = parsed.searchParams.get('round')
        requestedRounds.push(round)
        return Promise.resolve({
          ok: true,
          json: async () => ({
            self_user_id: 'user-1',
            round: '2',
            members: roster,
            predictions: [round2Pick],
            open_pickers: { 'm-r2': ['user-1'] },
          }),
        } as Response)
      })

      render(<GroupPicksTab groupId="g1" competitionId="c1" predictionsVisibility="public" />)
      expect(await screen.findByText(/4\s*×\s*3/)).toBeInTheDocument()
      expect(screen.getByRole('combobox')).toHaveValue('2')

      fetchSpy.mockRejectedValue(new Error('Failed to fetch'))
      for (let i = 0; i < 16; i++) {
        await act(() => vi.advanceTimersByTimeAsync(60_000))
      }

      expect(requestedRounds).toEqual(['default'])
      expect(screen.getByRole('combobox')).toHaveValue('2')
      expect(screen.getByText(/4\s*×\s*3/)).toBeInTheDocument()
      expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    } finally {
      vi.useRealTimers()
    }
  })

  it('preserva a rodada selecionada se outra entrar antes e cai na padrão se ela sumir', async () => {
    let currentMatches = [
      makeMatch({ id: 'm-r2', round: '2', round_label: 'Rodada 2', start_time: '2099-05-08T18:00:00Z' }),
      makeMatch({ id: 'm-r3', round: '3', round_label: 'Rodada 3', start_time: '2099-05-15T18:00:00Z' }),
    ]
    let currentDefault = '3'
    const round3Pick = { ...round2Pick, match_id: 'm-r3', predicted_home_score: 6, predicted_away_score: 1 }

    vi.spyOn(globalThis, 'fetch').mockImplementation((url) => {
      const parsed = parseFetchUrl(url)
      if (parsed.pathname.endsWith('/matches')) {
        return Promise.resolve({
          ok: true,
          json: async () => ({ matches: currentMatches, default_round: currentDefault }),
        } as Response)
      }
      const round = parsed.searchParams.get('round')
      const resolved = round === 'default' ? currentDefault : round
      const pred = resolved === '2' ? round2Pick : resolved === '3' ? round3Pick : round1Pick
      return Promise.resolve({
        ok: true,
        json: async () => ({
          self_user_id: 'user-1',
          round: resolved,
          members: roster,
          predictions: [pred],
          open_pickers: {},
        }),
      } as Response)
    })

    const { queryClient } = render(
      <GroupPicksTab groupId="g1" competitionId="c1" predictionsVisibility="public" />,
    )
    expect(await screen.findByText(/6\s*×\s*1/)).toBeInTheDocument()
    await userEvent.selectOptions(screen.getByRole('combobox'), 'Rodada 2')
    expect(await screen.findByText(/4\s*×\s*3/)).toBeInTheDocument()

    currentMatches = [
      makeMatch({ id: 'm-r1', round: '1', round_label: 'Rodada 1', start_time: '2099-05-01T18:00:00Z' }),
      ...currentMatches,
    ]
    await act(async () => {
      await queryClient.invalidateQueries({ queryKey: ['matches', 'c1'] })
    })
    await waitFor(() => expect(screen.getByRole('combobox')).toHaveValue('2'))
    expect(screen.getByText(/4\s*×\s*3/)).toBeInTheDocument()

    currentMatches = [
      makeMatch({ id: 'm-r1', round: '1', round_label: 'Rodada 1', start_time: '2099-05-01T18:00:00Z' }),
      makeMatch({ id: 'm-r3', round: '3', round_label: 'Rodada 3', start_time: '2099-05-15T18:00:00Z' }),
    ]
    currentDefault = '3'
    await act(async () => {
      await queryClient.invalidateQueries({ queryKey: ['matches', 'c1'] })
    })
    await waitFor(() => expect(screen.getByRole('combobox')).toHaveValue('3'))
    expect(await screen.findByText(/6\s*×\s*1/)).toBeInTheDocument()
  })

  it('não fixa rodada a partir de matches vencidos em cache antes do refetch concluir', async () => {
    const requestedRounds: Array<string | null> = []
    vi.spyOn(globalThis, 'fetch').mockImplementation((url) => {
      const parsed = parseFetchUrl(url)
      if (parsed.pathname.endsWith('/matches')) {
        return Promise.resolve({
          ok: true,
          json: async () => ({ matches: twoRoundsMatches, default_round: '2' }),
        } as Response)
      }
      const round = parsed.searchParams.get('round')
      requestedRounds.push(round)
      return Promise.resolve({
        ok: true,
        json: async () => ({
          self_user_id: 'user-1',
          round: round === 'default' ? '2' : round,
          members: roster,
          predictions: [round === '1' ? round1Pick : round2Pick],
          open_pickers: {},
        }),
      } as Response)
    })

    const queryClient = createTestQueryClient()
    queryClient.setQueryData(
      ['matches', 'c1'],
      { matches: twoRoundsMatches, default_round: '1' },
      { updatedAt: Date.now() - 120_000 },
    )

    render(<GroupPicksTab groupId="g1" competitionId="c1" predictionsVisibility="public" />, {
      queryClient,
    })
    expect(await screen.findByText(/4\s*×\s*3/)).toBeInTheDocument()
    expect(screen.getByRole('combobox')).toHaveValue('2')
    expect(requestedRounds).toEqual(['default'])
  })

  it('não troca de rodada no reveal pós-kickoff mesmo se default_round avançar no servidor', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      const kickoff = '2026-11-14T21:30:00.000Z'
      vi.setSystemTime(new Date('2026-11-14T21:29:50.000Z'))
      const matches = [
        makeMatch({ id: 'm-r1', round: '1', round_label: 'Rodada 1', start_time: kickoff }),
        makeMatch({
          id: 'm-r2',
          round: '2',
          round_label: 'Rodada 2',
          start_time: '2026-11-21T21:30:00.000Z',
        }),
      ]
      const requestedRounds: Array<string | null> = []
      vi.spyOn(globalThis, 'fetch').mockImplementation((url) => {
        const parsed = parseFetchUrl(url)
        const afterKickoff = Date.now() >= Date.parse(kickoff)
        if (parsed.pathname.endsWith('/matches')) {
          return Promise.resolve({
            ok: true,
            json: async () => ({ matches, default_round: afterKickoff ? '2' : '1' }),
          } as Response)
        }
        const round = parsed.searchParams.get('round')
        requestedRounds.push(round)
        const resolved = round === 'default' ? (afterKickoff ? '2' : '1') : round
        return Promise.resolve({
          ok: true,
          json: async () => ({
            self_user_id: 'user-1',
            round: resolved,
            members: roster,
            predictions:
              resolved === '2'
                ? [round2Pick]
                : afterKickoff
                  ? [
                      { ...round1Pick, locked: 1 },
                      {
                        ...round1Pick,
                        user_id: 'user-2',
                        user_display: 'Ana',
                        predicted_home_score: 0,
                        predicted_away_score: 3,
                        locked: 1,
                      },
                    ]
                  : [{ ...round1Pick, locked: 0 }],
            open_pickers: afterKickoff ? {} : { 'm-r1': ['user-1', 'user-2'] },
          }),
        } as Response)
      })

      const { queryClient } = render(
        <GroupPicksTab groupId="g1" competitionId="c1" predictionsVisibility="hidden" />,
      )
      expect(await screen.findByText(/5\s*×\s*0/)).toBeInTheDocument()

      await act(() => vi.advanceTimersByTimeAsync(10_000))
      await act(async () => {
        await queryClient.invalidateQueries({ queryKey: ['matches', 'c1'] })
      })

      expect(await screen.findByText(/0\s*×\s*3/)).toBeInTheDocument()
      expect(screen.getByRole('combobox')).toHaveValue('1')
      expect(requestedRounds).toEqual(['default', '1'])
    } finally {
      vi.useRealTimers()
    }
  })

  it('mantém seletor de rodada e oferece retry explícito quando a troca de rodada cai', async () => {
    let round1Attempts = 0
    vi.spyOn(globalThis, 'fetch').mockImplementation((url) => {
      const parsed = parseFetchUrl(url)
      if (parsed.pathname.endsWith('/matches')) {
        return Promise.resolve({
          ok: true,
          json: async () => ({ matches: twoRoundsMatches, default_round: '2' }),
        } as Response)
      }
      if (parsed.pathname.endsWith('/predictions/group')) {
        const round = parsed.searchParams.get('round')
        if (round === '1') {
          round1Attempts += 1
          if (round1Attempts === 1) {
            return Promise.reject(new Error('Failed to fetch'))
          }
          return Promise.resolve({
            ok: true,
            json: async () => ({
              self_user_id: 'user-1',
              round: '1',
              members: roster,
              predictions: [round1Pick],
              open_pickers: {},
            }),
          } as Response)
        }
        return Promise.resolve({
          ok: true,
          json: async () => ({
            self_user_id: 'user-1',
            round: '2',
            members: roster,
            predictions: [round2Pick],
            open_pickers: {},
          }),
        } as Response)
      }
      return Promise.reject(new Error(`Unexpected fetch: ${parsed}`))
    })

    render(<GroupPicksTab groupId="g1" competitionId="c1" predictionsVisibility="public" />)
    expect(await screen.findByText(/4\s*×\s*3/)).toBeInTheDocument()

    await userEvent.selectOptions(screen.getByRole('combobox'), 'Rodada 1')
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(screen.getByRole('combobox')).toHaveValue('1')
    expect(screen.queryByText(/4\s*×\s*3/)).not.toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }))
    expect(await screen.findByText(/5\s*×\s*0/)).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(round1Attempts).toBe(2)
  })

  it('promove de legado para por-rodada após rollout ao vivo e carrega a rodada histórica selecionada', async () => {
    let scopedBackend = false
    const requestedRounds: Array<string | null> = []
    vi.spyOn(globalThis, 'fetch').mockImplementation((url) => {
      const parsed = parseFetchUrl(url)
      if (parsed.pathname.endsWith('/matches')) {
        return Promise.resolve({
          ok: true,
          json: async () => ({ matches: twoRoundsMatches, default_round: '2' }),
        } as Response)
      }
      const round = parsed.searchParams.get('round')
      requestedRounds.push(round)
      if (!scopedBackend) {
        return Promise.resolve({
          ok: true,
          json: async () => ({
            self_user_id: 'user-1',
            members: roster,
            predictions: [round1Pick, round2Pick],
            open_pickers: { 'm-r2': ['user-1'] },
          }),
        } as Response)
      }
      const resolved = round === 'default' ? '2' : round
      return Promise.resolve({
        ok: true,
        json: async () => ({
          self_user_id: 'user-1',
          round: resolved,
          members: roster,
          predictions: [resolved === '1' ? round1Pick : round2Pick],
          open_pickers: {},
        }),
      } as Response)
    })

    const { queryClient } = render(
      <GroupPicksTab groupId="g1" competitionId="c1" predictionsVisibility="public" />,
    )
    expect(await screen.findByText(/4\s*×\s*3/)).toBeInTheDocument()
    await userEvent.selectOptions(screen.getByRole('combobox'), 'Rodada 1')
    expect(await screen.findByText(/5\s*×\s*0/)).toBeInTheDocument()
    expect(requestedRounds).toEqual(['default'])

    scopedBackend = true
    await act(async () => {
      await queryClient.invalidateQueries({ queryKey: ['groups', 'predictions', 'g1'] })
    })

    await waitFor(() => expect(requestedRounds).toEqual(['default', 'default', '1']))
    expect(await screen.findByText(/5\s*×\s*0/)).toBeInTheDocument()
    expect(screen.getByRole('combobox')).toHaveValue('1')
  })

  it('remonta em cache legado vencido após deploy da API nova e navega sem travar', async () => {
    let scopedBackend = false
    const requestedRounds: Array<string | null> = []
    vi.spyOn(globalThis, 'fetch').mockImplementation((url) => {
      const parsed = parseFetchUrl(url)
      if (parsed.pathname.endsWith('/matches')) {
        return Promise.resolve({
          ok: true,
          json: async () => ({ matches: twoRoundsMatches, default_round: '2' }),
        } as Response)
      }
      const round = parsed.searchParams.get('round')
      requestedRounds.push(round)
      if (!scopedBackend) {
        return Promise.resolve({
          ok: true,
          json: async () => ({
            self_user_id: 'user-1',
            members: roster,
            predictions: [round1Pick, round2Pick],
            open_pickers: {},
          }),
        } as Response)
      }
      const resolved = round === 'default' ? '2' : round
      return Promise.resolve({
        ok: true,
        json: async () => ({
          self_user_id: 'user-1',
          round: resolved,
          members: roster,
          predictions: [resolved === '1' ? round1Pick : round2Pick],
          open_pickers: {},
        }),
      } as Response)
    })

    const queryClient = createTestQueryClient()
    queryClient.setQueryData(
      ['groups', 'predictions', 'g1', 'round', 'default'],
      {
        self_user_id: 'user-1',
        members: roster,
        predictions: [round1Pick, round2Pick],
        open_pickers: {},
      },
      { updatedAt: Date.now() - 120_000 },
    )
    scopedBackend = true

    render(<GroupPicksTab groupId="g1" competitionId="c1" predictionsVisibility="public" />, {
      queryClient,
    })
    expect(await screen.findByText(/4\s*×\s*3/)).toBeInTheDocument()
    await waitFor(() => expect(requestedRounds).toEqual(['default']))

    await userEvent.selectOptions(screen.getByRole('combobox'), 'Rodada 1')
    expect(await screen.findByText(/5\s*×\s*0/)).toBeInTheDocument()
    expect(requestedRounds).toEqual(['default', '1'])
  })

  it('não volta ao esqueleto no refetch de competição sem jogos', async () => {
    const pendingRefetch: Array<(res: Response) => void> = []
    let matchesCalls = 0
    vi.spyOn(globalThis, 'fetch').mockImplementation((url) => {
      const parsed = parseFetchUrl(url)
      if (parsed.pathname.endsWith('/matches')) {
        matchesCalls += 1
        if (matchesCalls === 2) {
          return new Promise<Response>((resolve) => {
            pendingRefetch.push(resolve)
          })
        }
        return Promise.resolve({
          ok: true,
          json: async () => ({ matches: [], default_round: null }),
        } as Response)
      }
      return Promise.resolve({
        ok: true,
        json: async () => ({
          self_user_id: 'user-1',
          round: null,
          members: roster,
          predictions: [],
          open_pickers: {},
        }),
      } as Response)
    })

    const { queryClient } = render(
      <GroupPicksTab groupId="g1" competitionId="c1" predictionsVisibility="public" />,
    )
    expect(
      await screen.findByText('Nenhum jogo encontrado para esta competição.'),
    ).toBeInTheDocument()

    act(() => {
      void queryClient.invalidateQueries({ queryKey: ['matches', 'c1'] })
    })
    await waitFor(() => expect(matchesCalls).toBe(2))
    expect(screen.getByText('Nenhum jogo encontrado para esta competição.')).toBeInTheDocument()
    expect(screen.queryByText('Carregando palpites do grupo...')).not.toBeInTheDocument()

    pendingRefetch[0]?.({
      ok: true,
      json: async () => ({ matches: [], default_round: null }),
    } as Response)
  })

  it('reaproveita resposta legada canônica em rollback sem baixar a temporada a cada rodada', async () => {
    const threeRoundsMatches = [
      ...twoRoundsMatches,
      makeMatch({
        id: 'm-r3',
        round: '3',
        round_label: 'Rodada 3',
        status: 'scheduled',
        start_time: '2099-05-15T18:00:00Z',
      }),
    ]
    const round3Pick = {
      ...round2Pick,
      match_id: 'm-r3',
      predicted_home_score: 7,
      predicted_away_score: 2,
    }
    let scopedBackend = true
    const requestedRounds: Array<string | null> = []
    vi.spyOn(globalThis, 'fetch').mockImplementation((url) => {
      const parsed = parseFetchUrl(url)
      if (parsed.pathname.endsWith('/matches')) {
        return Promise.resolve({
          ok: true,
          json: async () => ({ matches: threeRoundsMatches, default_round: '3' }),
        } as Response)
      }
      const round = parsed.searchParams.get('round')
      requestedRounds.push(round)
      if (!scopedBackend) {
        return Promise.resolve({
          ok: true,
          json: async () => ({
            self_user_id: 'user-1',
            members: roster,
            predictions: [round1Pick, round2Pick, round3Pick],
            open_pickers: {},
          }),
        } as Response)
      }
      const resolved = round === 'default' ? '3' : round
      const pred = resolved === '1' ? round1Pick : resolved === '2' ? round2Pick : round3Pick
      return Promise.resolve({
        ok: true,
        json: async () => ({
          self_user_id: 'user-1',
          round: resolved,
          members: roster,
          predictions: [pred],
          open_pickers: {},
        }),
      } as Response)
    })

    const { queryClient } = render(
      <GroupPicksTab groupId="g1" competitionId="c1" predictionsVisibility="public" />,
    )
    expect(await screen.findByText(/7\s*×\s*2/)).toBeInTheDocument()
    expect(requestedRounds).toEqual(['default'])

    scopedBackend = false
    await userEvent.selectOptions(screen.getByRole('combobox'), 'Rodada 1')
    expect(await screen.findByText(/5\s*×\s*0/)).toBeInTheDocument()
    expect(requestedRounds).toEqual(['default', '1'])

    await userEvent.selectOptions(screen.getByRole('combobox'), 'Rodada 2')
    expect(await screen.findByText(/4\s*×\s*3/)).toBeInTheDocument()
    expect(requestedRounds).toEqual(['default', '1'])

    scopedBackend = true
    await act(async () => {
      await queryClient.invalidateQueries({ queryKey: ['groups', 'predictions', 'g1'] })
    })
    await waitFor(() => expect(requestedRounds).toEqual(['default', '1', '2']))
    expect(await screen.findByText(/4\s*×\s*3/)).toBeInTheDocument()
  })

  it('limpa chave legada ao receber resposta por rodada no rollout e não serve rodada antiga', async () => {
    let scopedBackend = false
    const requestedRounds: Array<string | null> = []
    vi.spyOn(globalThis, 'fetch').mockImplementation((url) => {
      const parsed = parseFetchUrl(url)
      if (parsed.pathname.endsWith('/matches')) {
        return Promise.resolve({
          ok: true,
          json: async () => ({ matches: twoRoundsMatches, default_round: '2' }),
        } as Response)
      }
      const round = parsed.searchParams.get('round')
      requestedRounds.push(round)
      if (!scopedBackend) {
        return Promise.resolve({
          ok: true,
          json: async () => ({
            self_user_id: 'user-1',
            members: roster,
            predictions: [round1Pick, round2Pick],
            open_pickers: {},
          }),
        } as Response)
      }
      const resolved = round === 'default' ? '2' : round
      const updatedRound1 = { ...round1Pick, predicted_home_score: 8, predicted_away_score: 1 }
      return Promise.resolve({
        ok: true,
        json: async () => ({
          self_user_id: 'user-1',
          round: resolved,
          members: roster,
          predictions: [resolved === '1' ? updatedRound1 : round2Pick],
          open_pickers: {},
        }),
      } as Response)
    })

    const { queryClient } = render(
      <GroupPicksTab groupId="g1" competitionId="c1" predictionsVisibility="public" />,
    )
    expect(await screen.findByText(/4\s*×\s*3/)).toBeInTheDocument()

    scopedBackend = true
    await act(async () => {
      await queryClient.invalidateQueries({
        queryKey: ['groups', 'predictions', 'g1', 'round', 'default'],
        exact: true,
      })
    })
    await waitFor(() => expect(requestedRounds).toEqual(['default', 'default']))

    await userEvent.selectOptions(screen.getByRole('combobox'), 'Rodada 1')
    expect(await screen.findByText(/8\s*×\s*1/)).toBeInTheDocument()
    expect(requestedRounds).toEqual(['default', 'default', '1'])
  })

  it('preserva dataUpdatedAt original da resposta legada sem estender janela de 30s', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      const threeRoundsMatches = [
        ...twoRoundsMatches,
        makeMatch({
          id: 'm-r3',
          round: '3',
          round_label: 'Rodada 3',
          status: 'scheduled',
          start_time: '2099-05-15T18:00:00Z',
        }),
      ]
      const round3Pick = {
        ...round2Pick,
        match_id: 'm-r3',
        predicted_home_score: 7,
        predicted_away_score: 2,
      }
      let scopedBackend = true
      let round2Home = 4
      const requestedRounds: Array<string | null> = []
      vi.spyOn(globalThis, 'fetch').mockImplementation((url) => {
        const parsed = parseFetchUrl(url)
        if (parsed.pathname.endsWith('/matches')) {
          return Promise.resolve({
            ok: true,
            json: async () => ({ matches: threeRoundsMatches, default_round: '3' }),
          } as Response)
        }
        const round = parsed.searchParams.get('round')
        requestedRounds.push(round)
        const currentR2 = { ...round2Pick, predicted_home_score: round2Home, predicted_away_score: 3 }
        if (!scopedBackend) {
          return Promise.resolve({
            ok: true,
            json: async () => ({
              self_user_id: 'user-1',
              members: roster,
              predictions: [round1Pick, currentR2, round3Pick],
              open_pickers: {},
            }),
          } as Response)
        }
        const resolved = round === 'default' ? '3' : round
        const pred = resolved === '1' ? round1Pick : resolved === '2' ? currentR2 : round3Pick
        return Promise.resolve({
          ok: true,
          json: async () => ({
            self_user_id: 'user-1',
            round: resolved,
            members: roster,
            predictions: [pred],
            open_pickers: {},
          }),
        } as Response)
      })

      render(<GroupPicksTab groupId="g1" competitionId="c1" predictionsVisibility="public" />)
      expect(await screen.findByText(/7\s*×\s*2/)).toBeInTheDocument()

      scopedBackend = false
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
      await user.selectOptions(screen.getByRole('combobox'), 'Rodada 1')
      expect(await screen.findByText(/5\s*×\s*0/)).toBeInTheDocument()
      expect(requestedRounds).toEqual(['default', '1'])

      await act(() => vi.advanceTimersByTimeAsync(25_000))
      await user.selectOptions(screen.getByRole('combobox'), 'Rodada 2')
      expect(await screen.findByText(/4\s*×\s*3/)).toBeInTheDocument()
      expect(requestedRounds).toEqual(['default', '1'])

      round2Home = 9
      await act(() => vi.advanceTimersByTimeAsync(7_000))
      await user.selectOptions(screen.getByRole('combobox'), 'Rodada 1')
      await user.selectOptions(screen.getByRole('combobox'), 'Rodada 2')
      expect(await screen.findByText(/9\s*×\s*3/)).toBeInTheDocument()
    } finally {
      vi.useRealTimers()
    }
  })

  it('lê o cache legado uma única vez na fronteira de 30s sem resetar dataUpdatedAt', async () => {
    const legacyUpdatedAt = 100_000
    let nowMs = legacyUpdatedAt + 29_999
    vi.spyOn(Date, 'now').mockImplementation(() => {
      const current = nowMs
      if (nowMs === legacyUpdatedAt + 29_999) nowMs = legacyUpdatedAt + 30_000
      return current
    })

    const queryClient = createTestQueryClient()
    queryClient.setQueryData(
      ['matches', 'c1'],
      { matches: twoRoundsMatches, default_round: '2' },
      { updatedAt: legacyUpdatedAt + 29_000 },
    )
    queryClient.setQueryData(
      ['groups', 'predictions', 'g1', 'legacy'],
      {
        self_user_id: 'user-1',
        members: roster,
        predictions: [round1Pick, round2Pick],
        open_pickers: {},
      },
      { updatedAt: legacyUpdatedAt },
    )

    let picksCalls = 0
    vi.spyOn(globalThis, 'fetch').mockImplementation((url) => {
      const parsed = parseFetchUrl(url)
      if (parsed.pathname.endsWith('/matches')) {
        return Promise.resolve({
          ok: true,
          json: async () => ({ matches: twoRoundsMatches, default_round: '2' }),
        } as Response)
      }
      picksCalls += 1
      return Promise.resolve({
        ok: true,
        json: async () => ({
          self_user_id: 'user-1',
          round: '2',
          members: roster,
          predictions: [{ ...round2Pick, predicted_home_score: 9, predicted_away_score: 8 }],
          open_pickers: {},
        }),
      } as Response)
    })

    render(<GroupPicksTab groupId="g1" competitionId="c1" predictionsVisibility="public" />, {
      queryClient,
    })
    expect(await screen.findByText(/9\s*×\s*8/)).toBeInTheDocument()
    expect(picksCalls).toBe(1)
  })
})
