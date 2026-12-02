import { focusManager, QueryClient } from '@tanstack/react-query'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import * as ga from '../../analytics/ga'
import { renderWithQuery } from '../../test-utils'
import { memberPredictionsQueryKey } from './hooks/useMemberPredictions'
import LeaderboardTab from './LeaderboardTab'

vi.mock('../../analytics/ga', () => ({ trackEvent: vi.fn() }))
const mockTrackEvent = vi.mocked(ga.trackEvent)

const members = [
  {
    user_id: 'u1',
    display_name: 'Pedro',
    avatar_url: null,
    role: 'owner',
    joined_at: '2026-01-01T00:00:00Z',
    total_points: 20,
    exact_hits: 3,
  },
  {
    user_id: 'u2',
    display_name: 'Ana',
    avatar_url: null,
    role: 'member',
    joined_at: '2026-01-02T00:00:00Z',
    total_points: 10,
    exact_hits: 1,
  },
]

type RoundStandingsBody = {
  round: string | null
  standings: {
    user_id: string
    round_points: number
    position_change: number | null
    streak?: number
  }[]
}

const noRound: RoundStandingsBody = { round: null, standings: [] }

function mockFetch(roundStandings: RoundStandingsBody | Error | Promise<Response> = noRound) {
  vi.spyOn(globalThis, 'fetch').mockImplementation((url) => {
    const u = url.toString()
    if (u.includes('/predictions/user')) {
      return Promise.resolve({
        ok: true,
        json: async () => ({ predictions: [] }),
      } as Response)
    }
    if (u.includes('/round-standings')) {
      if (roundStandings instanceof Promise) return roundStandings
      if (roundStandings instanceof Error) return Promise.reject(roundStandings)
      return Promise.resolve({
        ok: true,
        json: async () => roundStandings,
      } as Response)
    }
    if (u.includes('/members')) {
      return Promise.resolve({
        ok: true,
        json: async () => ({ members }),
      } as Response)
    }
    return Promise.reject(new Error(`Unexpected fetch: ${u}`))
  })
}

describe('LeaderboardTab header and badges', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  it('names the numeric columns in full for screen readers, with short visible labels', async () => {
    mockFetch()
    renderWithQuery(<LeaderboardTab groupId="g1" currentUserId="u1" />)

    await waitFor(() => screen.getByText('Ana'))
    const exact = screen.getByRole('columnheader', { name: 'Placares exatos' })
    expect(exact).not.toHaveAttribute('aria-label')
    expect(within(exact).getByText('Ex.')).toHaveAttribute('aria-hidden', 'true')
    expect(within(exact).getByText('Placares exatos')).not.toHaveAttribute('aria-hidden')
    const points = screen.getByRole('columnheader', { name: 'Pontos' })
    expect(points).not.toHaveAttribute('aria-label')
    expect(within(points).getByText('Pts')).toHaveAttribute('aria-hidden', 'true')
  })

  it('groups the admin and você badges under the member name', async () => {
    mockFetch()
    renderWithQuery(<LeaderboardTab groupId="g1" currentUserId="u1" />)

    await waitFor(() => screen.getByText('Pedro'))
    const badges = screen.getByText('admin').parentElement as HTMLElement
    expect(badges).toContainElement(screen.getByText('você'))
    expect(badges.parentElement).toContainElement(screen.getByText('Pedro'))
  })
})

describe('LeaderboardTab rodada', () => {
  const round34: RoundStandingsBody = {
    round: '34',
    standings: [
      { user_id: 'u1', round_points: 7, position_change: 2 },
      { user_id: 'u2', round_points: 0, position_change: -1 },
    ],
  }

  beforeEach(() => {
    vi.restoreAllMocks()
  })

  function rowOf(name: string) {
    return screen.getByText(name).closest('tr') as HTMLElement
  }

  it('mostra a coluna da rodada entre Jogador e Pontos, com nome completo para leitor de tela', async () => {
    mockFetch(round34)
    renderWithQuery(<LeaderboardTab groupId="g1" currentUserId="u1" />)

    await waitFor(() => screen.getByText('Ana'))
    const headers = screen.getAllByRole('columnheader').map((h) => h.textContent)
    expect(headers[1]).toBe('Jogador')
    expect(headers[3]).toContain('Pontos')

    const column = screen.getByRole('columnheader', { name: 'Pontos na rodada 34' })
    expect(within(column).getByText('Rodada 34')).toHaveAttribute('aria-hidden', 'true')
    expect(within(column).getByText('R34')).toHaveAttribute('aria-hidden', 'true')
    expect(within(column).getByText('Pontos na rodada 34')).not.toHaveAttribute('aria-hidden')
  })

  it('mostra +N para pontos positivos e 0 para zero', async () => {
    mockFetch(round34)
    renderWithQuery(<LeaderboardTab groupId="g1" currentUserId="u1" />)

    await waitFor(() => screen.getByText('Ana'))
    expect(within(rowOf('Pedro')).getByText('+7')).toBeInTheDocument()
    expect(within(rowOf('Ana')).getByText('0')).toBeInTheDocument()
  })

  it('mostra traço para membro sem linha na resposta', async () => {
    mockFetch({
      round: '34',
      standings: [{ user_id: 'u1', round_points: 7, position_change: 0 }],
    })
    renderWithQuery(<LeaderboardTab groupId="g1" currentUserId="u1" />)

    await waitFor(() => screen.getByText('Ana'))
    const ana = within(rowOf('Ana'))
    expect(ana.getByText('–')).toHaveAttribute('aria-hidden', 'true')
    expect(ana.getByText('sem dados da rodada')).toHaveClass('sr-only')
  })

  it('mostra as setas com a variação em texto para leitor de tela', async () => {
    mockFetch(round34)
    renderWithQuery(<LeaderboardTab groupId="g1" currentUserId="u1" />)

    await waitFor(() => screen.getByText('Ana'))
    const pedro = within(rowOf('Pedro'))
    expect(pedro.getByText('▲2')).toHaveAttribute('aria-hidden', 'true')
    expect(pedro.getByText('— subiu 2 posições').textContent).toBe(' — subiu 2 posições')
    const ana = within(rowOf('Ana'))
    expect(ana.getByText('▼1')).toHaveAttribute('aria-hidden', 'true')
    expect(ana.getByText('— caiu 1 posição').textContent).toBe(' — caiu 1 posição')
  })

  it('não mostra seta para variação 0 ou null', async () => {
    mockFetch({
      round: '34',
      standings: [
        { user_id: 'u1', round_points: 7, position_change: 0 },
        { user_id: 'u2', round_points: 3, position_change: null },
      ],
    })
    renderWithQuery(<LeaderboardTab groupId="g1" currentUserId="u1" />)

    await waitFor(() => screen.getByText('Ana'))
    expect(screen.queryByText(/[▲▼]/)).not.toBeInTheDocument()
    expect(screen.queryByText(/subiu|caiu/)).not.toBeInTheDocument()
  })

  it('não mostra a coluna nem o aviso com round null', async () => {
    mockFetch(noRound)
    renderWithQuery(<LeaderboardTab groupId="g1" currentUserId="u1" />)

    await waitFor(() => screen.getByText('Ana'))
    expect(screen.getAllByRole('columnheader')).toHaveLength(4)
    expect(screen.queryByText(/As setas comparam/)).not.toBeInTheDocument()
  })

  it('mostra o aviso das setas quando há ao menos uma variação', async () => {
    mockFetch(round34)
    renderWithQuery(<LeaderboardTab groupId="g1" currentUserId="u1" />)

    await waitFor(() => screen.getByText('Ana'))
    expect(
      screen.getByText('As setas comparam com a posição antes da rodada 34.'),
    ).toBeInTheDocument()
  })

  it('não mostra o aviso das setas quando ninguém mudou de posição', async () => {
    mockFetch({
      round: '34',
      standings: [
        { user_id: 'u1', round_points: 7, position_change: 0 },
        { user_id: 'u2', round_points: 3, position_change: 0 },
      ],
    })
    renderWithQuery(<LeaderboardTab groupId="g1" currentUserId="u1" />)

    await waitFor(() => screen.getByText('Ana'))
    expect(screen.getByRole('columnheader', { name: 'Pontos na rodada 34' })).toBeInTheDocument()
    expect(screen.queryByText(/As setas comparam/)).not.toBeInTheDocument()
  })

  it('não mostra o aviso das setas na primeira rodada, em que toda variação é null', async () => {
    mockFetch({
      round: '1',
      standings: [
        { user_id: 'u1', round_points: 7, position_change: null },
        { user_id: 'u2', round_points: 3, position_change: null },
      ],
    })
    renderWithQuery(<LeaderboardTab groupId="g1" currentUserId="u1" />)

    await waitFor(() => screen.getByText('Ana'))
    expect(screen.getByRole('columnheader', { name: 'Pontos na rodada 1' })).toBeInTheDocument()
    expect(screen.queryByText(/As setas comparam/)).not.toBeInTheDocument()
  })

  it('segue sem erro de tela e sem coluna quando o endpoint da rodada falha', async () => {
    mockFetch(new Error('falhou'))
    renderWithQuery(<LeaderboardTab groupId="g1" currentUserId="u1" />)

    await waitFor(() => screen.getByText('Ana'))
    expect(screen.getAllByRole('columnheader')).toHaveLength(4)
    expect(screen.queryByText(/[▲▼]/)).not.toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('só desenha a tabela depois da resposta da rodada', async () => {
    let finish: (r: Response) => void = () => {}
    mockFetch(new Promise<Response>((resolve) => (finish = resolve)))
    renderWithQuery(<LeaderboardTab groupId="g1" currentUserId="u1" />)

    await waitFor(() =>
      expect(vi.mocked(globalThis.fetch).mock.calls.map((c) => c[0].toString())).toEqual(
        expect.arrayContaining([expect.stringContaining('/members')]),
      ),
    )
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(screen.queryByText('Ana')).not.toBeInTheDocument()
    expect(screen.getByText('Carregando classificação...')).toBeInTheDocument()

    finish({ ok: true, json: async () => round34 } as Response)

    await waitFor(() => screen.getByText('Ana'))
    expect(screen.getByRole('columnheader', { name: 'Pontos na rodada 34' })).toBeInTheDocument()
  })

  it('mostra o erro assim que a lista de membros falha, sem esperar a rodada', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation((url) => {
      if (url.toString().includes('/round-standings')) return new Promise<Response>(() => {})
      return Promise.resolve({ ok: false, json: async () => ({}) } as Response)
    })
    renderWithQuery(<LeaderboardTab groupId="g1" currentUserId="u1" />)

    await waitFor(() => screen.getByText('Erro ao carregar membros'))
  })
})

describe('LeaderboardTab selos da rodada', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  function standing(user_id: string, round_points: number, streak = 0) {
    return { user_id, round_points, position_change: 0, streak }
  }

  async function renderWith(...rows: ReturnType<typeof standing>[]) {
    mockFetch({ round: '34', standings: rows })
    renderWithQuery(<LeaderboardTab groupId="g1" currentUserId="u1" />)
    await waitFor(() => screen.getByText('Ana'))
  }

  function rowOf(name: string) {
    return within(screen.getByText(name).closest('tr') as HTMLElement)
  }

  it('coroa quem fez a maior pontuação da rodada', async () => {
    await renderWith(standing('u1', 3), standing('u2', 7))

    expect(rowOf('Ana').getByText('rei da rodada')).toBeInTheDocument()
    expect(rowOf('Pedro').queryByText('rei da rodada')).not.toBeInTheDocument()
  })

  it('coroa os dois no empate', async () => {
    await renderWith(standing('u1', 7), standing('u2', 7))

    expect(screen.getAllByText('rei da rodada')).toHaveLength(2)
  })

  it('não coroa ninguém quando ninguém pontuou', async () => {
    await renderWith(standing('u1', 0), standing('u2', 0))

    expect(screen.queryByText('rei da rodada')).not.toBeInTheDocument()
  })

  it('não coroa ninguém sem rodada de referência', async () => {
    mockFetch(noRound)
    renderWithQuery(<LeaderboardTab groupId="g1" currentUserId="u1" />)
    await waitFor(() => screen.getByText('Ana'))

    expect(screen.queryByText('rei da rodada')).not.toBeInTheDocument()
  })

  it('mostra o selo do rei no mesmo grupo dos selos de admin e você', async () => {
    await renderWith(standing('u1', 7), standing('u2', 3))

    const badges = rowOf('Pedro').getByText('admin').parentElement as HTMLElement
    expect(badges).toContainElement(rowOf('Pedro').getByText('rei da rodada'))
  })

  it('mostra o selo de sequência a partir de 3 rodadas', async () => {
    await renderWith(standing('u1', 1, 3), standing('u2', 1, 5))

    expect(rowOf('Pedro').getByText('3 seguidas')).toBeInTheDocument()
    expect(rowOf('Ana').getByText('5 seguidas')).toBeInTheDocument()
  })

  it('leva ao perfil a mesma sequência exibida no ranking', async () => {
    await renderWith(standing('u1', 1, 8), standing('u2', 1, 5))
    await userEvent.click(screen.getByText('Ana'))
    expect(
      await screen.findByText(
        '5 rodadas seguidas com pelo menos 80% dos jogos exigidos palpitados (até a rodada 34).',
      ),
    ).toBeInTheDocument()
  })

  it('não mostra o selo de sequência com 2 rodadas', async () => {
    await renderWith(standing('u1', 1, 2), standing('u2', 1, 0))

    expect(screen.queryByText(/seguidas/)).not.toBeInTheDocument()
  })

  it('não mostra o selo de sequência quando a resposta não traz a linha do membro', async () => {
    await renderWith(standing('u1', 1, 4))

    expect(rowOf('Ana').queryByText(/seguidas/)).not.toBeInTheDocument()
  })

  it('dá o texto completo da sequência ao leitor de tela e ao title', async () => {
    await renderWith(standing('u1', 1), standing('u2', 1, 5))

    const label = '5 rodadas seguidas com pelo menos 80% dos jogos exigidos palpitados'
    const ana = rowOf('Ana')
    expect(ana.getByText('5 seguidas')).toHaveAttribute('aria-hidden', 'true')
    expect(ana.getByText(label)).toHaveClass('sr-only')
    expect(ana.getByTitle(label)).toContainElement(ana.getByText('5 seguidas'))
  })

  it('mostra os selos a quem não é admin nem o próprio usuário', async () => {
    await renderWith(standing('u1', 1), standing('u2', 9, 4))

    const ana = rowOf('Ana')
    expect(ana.queryByText('admin')).not.toBeInTheDocument()
    expect(ana.queryByText('você')).not.toBeInTheDocument()
    expect(ana.getByText('rei da rodada').parentElement).toContainElement(
      ana.getByText('4 seguidas'),
    )
  })

  it('mostra o maior marco a partir dos exatos do membro, mesmo sem rodada', async () => {
    const richMembers = [
      { ...members[0], exact_hits: 16 },
      { ...members[1], exact_hits: 1 },
    ]
    vi.spyOn(globalThis, 'fetch').mockImplementation((url) => {
      const u = url.toString()
      if (u.includes('/round-standings')) {
        return Promise.resolve({
          ok: true,
          json: async () => ({ round: null, standings: [] }),
        } as Response)
      }
      if (u.includes('/members')) {
        return Promise.resolve({
          ok: true,
          json: async () => ({ members: richMembers }),
        } as Response)
      }
      return Promise.reject(new Error(`Unexpected fetch: ${u}`))
    })
    renderWithQuery(<LeaderboardTab groupId="g1" currentUserId="u1" />)
    await waitFor(() => screen.getByText('Ana'))

    const pedro = rowOf('Pedro')
    const label = 'Marcos de 5 e 15 placares exatos neste grupo'
    expect(pedro.getByText('15 exatos')).toHaveAttribute('aria-hidden', 'true')
    expect(pedro.getByText(label)).toHaveClass('sr-only')
    expect(pedro.getByTitle(label)).toContainElement(pedro.getByText('15 exatos'))
    expect(rowOf('Ana').queryByText(/exatos/)).not.toBeInTheDocument()
  })

  it('não inventa selo de marco com zero exatos', async () => {
    mockFetch(noRound)
    renderWithQuery(<LeaderboardTab groupId="g1" currentUserId="u1" />)
    await waitFor(() => screen.getByText('Ana'))

    expect(screen.queryByText('5 exatos')).not.toBeInTheDocument()
    expect(screen.queryByText('15 exatos')).not.toBeInTheDocument()
    expect(screen.queryByText('30 exatos')).not.toBeInTheDocument()
  })

  it('mostra nome longo com admin, você, rei, sequência, marco e improvável no mesmo grupo de selos', async () => {
    const longName = 'Maria Fernanda Albuquerque dos Santos Extra'
    const richMembers = [
      { ...members[0], display_name: longName, exact_hits: 15 },
      { ...members[1], exact_hits: 1 },
    ]
    vi.spyOn(globalThis, 'fetch').mockImplementation((url) => {
      const u = url.toString()
      if (u.includes('/round-standings')) {
        return Promise.resolve({
          ok: true,
          json: async () => ({
            round: '34',
            standings: [
              {
                user_id: 'u1',
                round_points: 9,
                position_change: 1,
                streak: 5,
                exact_hits: 15,
                exact_milestone: 15,
                exact_milestones_crossed: [],
                unlikely_exact: true,
              },
              {
                user_id: 'u2',
                round_points: 0,
                position_change: -1,
                streak: 0,
                unlikely_exact: false,
              },
            ],
          }),
        } as Response)
      }
      if (u.includes('/members')) {
        return Promise.resolve({
          ok: true,
          json: async () => ({ members: richMembers }),
        } as Response)
      }
      return Promise.reject(new Error(`Unexpected fetch: ${u}`))
    })

    renderWithQuery(<LeaderboardTab groupId="g1" currentUserId="u1" />)
    await waitFor(() => screen.getByText(longName))

    const pedro = rowOf(longName)
    const badges = pedro.getByText('admin').parentElement as HTMLElement
    expect(badges).toContainElement(pedro.getByText('você'))
    expect(badges).toContainElement(pedro.getByText('rei da rodada'))
    expect(badges).toContainElement(pedro.getByText('5 seguidas'))
    expect(badges).toContainElement(pedro.getByText('15 exatos'))
    expect(badges).toContainElement(pedro.getByText('improvável'))
    expect(badges.parentElement).toContainElement(screen.getByText(longName))
    expect(rowOf('Ana').queryByText('improvável')).not.toBeInTheDocument()
  })
})

describe('LeaderboardTab – analytics', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    mockTrackEvent.mockClear()
  })

  it('fires click_leaderboard_ver_palpites when a member row is clicked', async () => {
    mockFetch()
    renderWithQuery(<LeaderboardTab groupId="g1" currentUserId="u1" />)

    await waitFor(() => screen.getByText('Ana'))
    await userEvent.click(screen.getByText('Ana'))

    expect(mockTrackEvent).toHaveBeenCalledWith('click_leaderboard_ver_palpites')
  })
})

describe('LeaderboardTab regras', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  it('mostra o desempate sob a tabela e abre as regras pelo link', async () => {
    mockFetch()
    const onOpenRules = vi.fn()
    renderWithQuery(
      <LeaderboardTab
        groupId="g1"
        currentUserId="u1"
        tiebreakNote="Ordem do ranking: mais pontos."
        onOpenRules={onOpenRules}
      />,
    )

    await waitFor(() => screen.getByText('Ana'))
    expect(screen.getByText('Ordem do ranking: mais pontos.')).toBeInTheDocument()

    const link = screen.getByRole('button', { name: 'Como pontua' })
    await userEvent.click(link)

    expect(onOpenRules).toHaveBeenCalledOnce()
  })

  it('não mostra a linha de regras sem as props', async () => {
    mockFetch()
    renderWithQuery(<LeaderboardTab groupId="g1" currentUserId="u1" />)

    await waitFor(() => screen.getByText('Ana'))
    expect(screen.queryByRole('button', { name: 'Como pontua' })).not.toBeInTheDocument()
  })
})

describe('LeaderboardTab modal de palpites', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  it('desmonta o modal ao fechar e não refaz a consulta quando a janela volta ao foco', async () => {
    mockFetch()
    const queryClient = new QueryClient({
      defaultOptions: {
        queries: {
          retry: false,
          refetchOnWindowFocus: true,
          staleTime: 0,
          networkMode: 'always',
        },
      },
    })
    const predictionsFetches = () =>
      vi
        .mocked(globalThis.fetch)
        .mock.calls.filter(([url]) => url.toString().includes('/predictions/user')).length

    renderWithQuery(<LeaderboardTab groupId="g1" currentUserId="u1" />, { queryClient })
    await waitFor(() => screen.getByText('Ana'))

    const user = userEvent.setup()
    await user.click(screen.getByText('Ana'))
    expect(await screen.findByRole('dialog', { name: 'Palpites de Ana' })).toBeInTheDocument()
    await waitFor(() => expect(predictionsFetches()).toBe(1))
    expect(
      queryClient.getQueryCache().find({ queryKey: memberPredictionsQueryKey('g1', 'u2') })?.getObserversCount(),
    ).toBe(1)

    await user.click(screen.getByRole('button', { name: 'Fechar' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    await waitFor(() =>
      expect(
        queryClient.getQueryCache().find({ queryKey: memberPredictionsQueryKey('g1', 'u2') })?.getObserversCount(),
      ).toBe(0),
    )

    focusManager.setFocused(false)
    focusManager.setFocused(true)
    await queryClient.invalidateQueries({ queryKey: memberPredictionsQueryKey('g1', 'u2') })
    await new Promise((resolve) => setTimeout(resolve, 20))

    expect(predictionsFetches()).toBe(1)
  })
})
