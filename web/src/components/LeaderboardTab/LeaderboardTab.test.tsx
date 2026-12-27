import { focusManager, QueryClient } from '@tanstack/react-query'
import { act, screen, waitFor, within } from '@testing-library/react'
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

type PeriodStandingsBody = {
  turno: { cut_round: number; last_round: number } | null
  months: string[]
  standings: Record<string, { user_id: string; points: number; exact_hits: number }[]>
}

type LivePartialBody =
  | { status: 'none' }
  | {
      status: 'live'
      round: string
      updated_at: string
      next_start?: string
      standings: {
        user_id: string
        position: number
        round_points: number
        round_exact: number
        season_position?: number
        season_points?: number
        season_exact?: number
      }[]
    }

const noRound: RoundStandingsBody = { round: null, standings: [] }
const noPartial: LivePartialBody = { status: 'none' }

function mockFetch(
  roundStandings: RoundStandingsBody | Error | Promise<Response> = noRound,
  periodOrPartial?: PeriodStandingsBody | LivePartialBody | Error,
  membersOverride?: typeof members,
) {
  vi.spyOn(globalThis, 'fetch').mockImplementation((url) => {
    const u = url.toString()
    if (u.includes('/predictions/user')) {
      return Promise.resolve({
        ok: true,
        json: async () => ({ predictions: [] }),
      } as Response)
    }
    if (u.includes('/period-standings')) {
      if (!periodOrPartial) return Promise.reject(new Error(`Unexpected fetch: ${u}`))
      if (periodOrPartial instanceof Error) return Promise.reject(periodOrPartial)
      return Promise.resolve({
        ok: true,
        json: async () => periodOrPartial,
      } as Response)
    }
    if (u.includes('/live-partial')) {
      if (periodOrPartial instanceof Error) return Promise.reject(periodOrPartial)
      return Promise.resolve({
        ok: true,
        json: async () => periodOrPartial ?? noPartial,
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
        json: async () => ({ members: membersOverride ?? members }),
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
    expect(within(exact).getByText('Exat.')).toHaveAttribute('aria-hidden', 'true')
    expect(within(exact).getByText('Placares exatos')).not.toHaveAttribute('aria-hidden')
    const points = screen.getByRole('columnheader', { name: 'Pontos' })
    expect(points).not.toHaveAttribute('aria-label')
    expect(within(points).getByText('Pts')).toHaveAttribute('aria-hidden', 'true')
  })

  it('marca o usuário com (você) no nome e deixa o admin como texto sob o nome', async () => {
    mockFetch()
    renderWithQuery(<LeaderboardTab groupId="g1" currentUserId="u1" />)

    await waitFor(() => screen.getByText('Pedro'))
    const pedro = screen.getByText('Pedro').closest('tr') as HTMLElement
    expect(within(pedro).getByText('(você)')).toBeInTheDocument()
    expect(within(pedro).getByText('admin')).toBeInTheDocument()
    const ana = screen.getByText('Ana').closest('tr') as HTMLElement
    expect(within(ana).queryByText('(você)')).not.toBeInTheDocument()
    expect(within(ana).queryByText('admin')).not.toBeInTheDocument()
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

  it('mostra a parcial provisória e ordena pela temporada já com os pontos ao vivo', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] })
    try {
      mockFetch(round34, {
        status: 'live',
        round: '35',
        updated_at: new Date().toISOString(),
        standings: [
          {
            user_id: 'u2',
            position: 1,
            round_points: 9,
            round_exact: 2,
            season_position: 2,
            season_points: 19,
            season_exact: 3,
          },
          {
            user_id: 'u1',
            position: 2,
            round_points: 1,
            round_exact: 0,
            season_position: 1,
            season_points: 21,
            season_exact: 3,
          },
        ],
      })
      renderWithQuery(<LeaderboardTab groupId="g1" currentUserId="u1" />)

      await waitFor(() => {
        expect(screen.getAllByText(/Parcial provisória/).length).toBeGreaterThan(0)
      })
      expect(screen.getByText(/atualizada às/)).toBeInTheDocument()
      expect(
        screen.getByRole('columnheader', { name: 'Pontos provisórios na rodada 35' }),
      ).toBeInTheDocument()
      const rows = screen.getAllByRole('row').slice(1)
      expect(rows.map((row) => row.textContent)).toEqual([
        expect.stringMatching(/^1.*Pedro.*\+1.*213$/),
        expect.stringMatching(/^2.*Ana.*\+9.*193$/),
      ])
      expect(screen.queryByText(/As setas comparam/)).not.toBeInTheDocument()
      await act(() => vi.advanceTimersByTime(16 * 60_000))
      expect(screen.getByRole('columnheader', { name: 'Pontos na rodada 34' })).toBeInTheDocument()
      await waitFor(() => expect(screen.queryAllByText(/Parcial provisória/)).toHaveLength(0))
    } finally {
      vi.useRealTimers()
    }
  })

  it('mantém a parcial entre jogos quando o último resultado já foi computado', async () => {
    mockFetch(round34, {
      status: 'live',
      round: '35',
      updated_at: new Date(Date.now() - 30 * 60_000).toISOString(),
      next_start: new Date(Date.now() + 30 * 60_000).toISOString(),
      standings: [],
    })
    renderWithQuery(<LeaderboardTab groupId="g1" currentUserId="u1" />)
    expect(await screen.findByText(/atualizada às/)).toBeInTheDocument()
  })

  it('mantém a ordem do grupo quando a parcial vem sem os totais da temporada', async () => {
    mockFetch(round34, {
      status: 'live',
      round: '35',
      updated_at: new Date().toISOString(),
      standings: [{ user_id: 'u2', position: 1, round_points: 9, round_exact: 2 }],
    })
    renderWithQuery(<LeaderboardTab groupId="g1" currentUserId="u1" />)
    await screen.findByText(/atualizada às/)
    const rows = screen.getAllByRole('row').slice(1)
    expect(within(rows[0]).getByText('Pedro')).toBeInTheDocument()
    expect(within(rows[0]).getByText('20')).toBeInTheDocument()
  })

  it('esconde a parcial quando a API devolve none', async () => {
    mockFetch(round34, { status: 'none' })
    renderWithQuery(<LeaderboardTab groupId="g1" currentUserId="u1" />)
    await waitFor(() => screen.getByText('Ana'))
    expect(screen.queryByText(/Parcial provisória/)).not.toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: 'Pontos na rodada 34' })).toBeInTheDocument()
  })

  it('mostra a coluna da rodada entre Nome e Pontos, com nome completo para leitor de tela', async () => {
    mockFetch(round34)
    renderWithQuery(<LeaderboardTab groupId="g1" currentUserId="u1" />)

    await waitFor(() => screen.getByText('Ana'))
    const headers = screen.getAllByRole('columnheader').map((h) => h.textContent)
    expect(headers[1]).toBe('Nome')
    expect(headers[3]).toContain('Pontos')

    const column = screen.getByRole('columnheader', { name: 'Pontos na rodada 34' })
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
    expect(pedro.getByText(', subiu 2 posições').textContent).toBe(', subiu 2 posições')
    const ana = within(rowOf('Ana'))
    expect(ana.getByText('▼1')).toHaveAttribute('aria-hidden', 'true')
    expect(ana.getByText(', caiu 1 posição').textContent).toBe(', caiu 1 posição')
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

    expect(await screen.findByText('Erro ao carregar membros')).toBeInTheDocument()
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

  it('mostra só o selo mais relevante sob o nome, sem pílula', async () => {
    await renderWith(standing('u1', 7, 5), standing('u2', 3))

    const pedro = rowOf('Pedro')
    expect(pedro.getByText('rei da rodada')).toBeInTheDocument()
    expect(pedro.queryByText('admin')).not.toBeInTheDocument()
    expect(pedro.queryByText('5 rodadas seguidas')).not.toBeInTheDocument()
  })

  it('mostra o selo de sequência a partir de 3 rodadas', async () => {
    await renderWith(standing('u1', 0, 3), standing('u2', 0, 5))

    expect(rowOf('Pedro').getByText('3 rodadas seguidas')).toBeInTheDocument()
    expect(rowOf('Ana').getByText('5 rodadas seguidas')).toBeInTheDocument()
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

  it('abre os palpites do membro pelo teclado', async () => {
    await renderWith(standing('u1', 1, 8), standing('u2', 1, 5))
    const name = await screen.findByRole('button', { name: 'Ver palpites de Ana' })
    name.focus()
    await userEvent.keyboard('{Enter}')
    expect(await screen.findByRole('heading', { name: 'Palpites de Ana' })).toBeInTheDocument()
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
    await renderWith(standing('u1', 1), standing('u2', 0, 5))

    const label = '5 rodadas seguidas com pelo menos 80% dos jogos exigidos palpitados'
    const ana = rowOf('Ana')
    const line = ana.getByTitle(label)
    expect(line).toContainElement(ana.getByText('5 rodadas seguidas'))
    expect(line.querySelector('.sr-only')).toHaveTextContent(label)
  })

  it('mostra os selos a quem não é admin nem o próprio usuário', async () => {
    await renderWith(standing('u1', 1), standing('u2', 9, 4))

    const ana = rowOf('Ana')
    expect(ana.queryByText('admin')).not.toBeInTheDocument()
    expect(ana.queryByText('(você)')).not.toBeInTheDocument()
    expect(ana.getByText('rei da rodada')).toBeInTheDocument()
    expect(ana.queryByText('4 rodadas seguidas')).not.toBeInTheDocument()
  })

  it('mostra o maior marco a partir dos exatos do membro, mesmo sem rodada', async () => {
    const richMembers = [
      { ...members[0], exact_hits: 16 },
      { ...members[1], exact_hits: 1 },
    ]
    vi.spyOn(globalThis, 'fetch').mockImplementation((url) => {
      const u = url.toString()
      if (u.includes('/live-partial')) {
        return Promise.resolve({
          ok: true,
          json: async () => noPartial,
        } as Response)
      }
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
    const line = pedro.getByTitle(label)
    expect(line).toContainElement(pedro.getByText('15 exatos'))
    expect(line.querySelector('.sr-only')).toHaveTextContent(label)
    expect(pedro.queryByText('admin')).not.toBeInTheDocument()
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

  it('mostra só um selo sob o nome longo e deixa os outros no modal de palpites', async () => {
    const longName = 'Maria Fernanda Albuquerque dos Santos Extra'
    const richMembers = [
      { ...members[0], display_name: longName, exact_hits: 15 },
      { ...members[1], exact_hits: 1 },
    ]
    vi.spyOn(globalThis, 'fetch').mockImplementation((url) => {
      const u = url.toString()
      if (u.includes('/live-partial')) {
        return Promise.resolve({
          ok: true,
          json: async () => noPartial,
        } as Response)
      }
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
    expect(pedro.getByText('(você)')).toBeInTheDocument()
    expect(pedro.getByText('rei da rodada')).toBeInTheDocument()
    for (const hidden of ['admin', '5 rodadas seguidas', '15 exatos', 'improvável']) {
      expect(pedro.queryByText(hidden)).not.toBeInTheDocument()
    }
    expect(rowOf('Ana').queryByText('improvável')).not.toBeInTheDocument()

    await userEvent.click(screen.getByText(longName))
    expect(
      await screen.findByText('rei da rodada · improvável · 5 rodadas seguidas · 15 exatos · admin'),
    ).toBeInTheDocument()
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

describe('LeaderboardTab compacto', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  it('mostra 8 linhas e abre o ranking completo por Ver ranking completo', async () => {
    const many = Array.from({ length: 12 }, (_, i) => ({
      ...members[1],
      user_id: `m${i}`,
      display_name: `Pessoa ${i + 1}`,
      total_points: 50 - i,
    }))
    vi.spyOn(globalThis, 'fetch').mockImplementation((url) => {
      const u = url.toString()
      const body = u.includes('/live-partial')
        ? noPartial
        : u.includes('/round-standings')
          ? noRound
          : { members: many }
      return Promise.resolve({ ok: true, json: async () => body } as Response)
    })
    renderWithQuery(<LeaderboardTab groupId="g1" currentUserId="m0" compact />)
    await waitFor(() => screen.getByText('Pessoa 1'))

    expect(screen.getAllByRole('row')).toHaveLength(9)
    expect(screen.queryByText('Pessoa 9')).not.toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Ver ranking completo' }))
    expect(screen.getAllByRole('row')).toHaveLength(13)
    expect(screen.getByRole('button', { name: 'Ver só os primeiros' })).toHaveAttribute(
      'aria-expanded',
      'true',
    )
  })

  it.each([
    { expectedRows: 3, defaultExpanded: false, rows: 3 },
    { expectedRows: 12, defaultExpanded: false, rows: 8 },
    { expectedRows: 12, defaultExpanded: true, rows: 12 },
  ])(
    'carrega com $rows linhas para $expectedRows membros (inteiro: $defaultExpanded)',
    ({ expectedRows, defaultExpanded, rows }) => {
      vi.spyOn(globalThis, 'fetch').mockImplementation(() => new Promise<Response>(() => {}))
      const { container } = renderWithQuery(
        <LeaderboardTab
          groupId="g1"
          currentUserId="u1"
          compact
          defaultExpanded={defaultExpanded}
          expectedRows={expectedRows}
        />,
      )

      expect(screen.getByRole('status')).toHaveTextContent('Carregando classificação...')
      expect(container.querySelectorAll('tbody tr')).toHaveLength(rows)
      expect(screen.queryByRole('table')).not.toBeInTheDocument()
    },
  )
})

describe('LeaderboardTab recortes de turno e mês', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    mockTrackEvent.mockClear()
  })

  const periodBody: PeriodStandingsBody = {
    turno: { cut_round: 19, last_round: 38 },
    months: ['2026-11', '2026-10'],
    standings: {
      'turno-1': [
        { user_id: 'u2', points: 12, exact_hits: 3 },
        { user_id: 'u1', points: 8, exact_hits: 1 },
      ],
      'turno-2': [
        { user_id: 'u1', points: 15, exact_hits: 5 },
        { user_id: 'u2', points: 9, exact_hits: 2 },
      ],
      '2026-11': [
        { user_id: 'u1', points: 10, exact_hits: 2 },
        { user_id: 'u2', points: 4, exact_hits: 0 },
      ],
      '2026-10': [
        { user_id: 'u2', points: 6, exact_hits: 1 },
        { user_id: 'u1', points: 2, exact_hits: 0 },
      ],
    },
  }

  function fetchUrls() {
    return vi.mocked(globalThis.fetch).mock.calls.map((call) => call[0].toString())
  }

  function rowOf(name: string) {
    return within(screen.getByText(name).closest('tr') as HTMLElement)
  }

  it('liga com pontos mostra Temporada, Turno e Mês, sem buscar o recorte antes do toque', async () => {
    mockFetch(noRound, periodBody)
    renderWithQuery(
      <LeaderboardTab groupId="g1" currentUserId="u1" competitionType="league" />,
    )

    await waitFor(() => screen.getByText('Ana'))
    const group = screen.getByRole('group', { name: 'Recorte do ranking' })
    expect(within(group).getAllByRole('button').map((b) => b.textContent)).toEqual([
      'Temporada',
      'Turno',
      'Mês',
    ])
    expect(within(group).getByRole('button', { name: 'Temporada' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    expect(fetchUrls().some((u) => u.includes('/period-standings'))).toBe(false)
  })

  it('enquanto o recorte carrega, mostra o seletor de turno e o esqueleto com uma linha por membro', async () => {
    mockFetch(noRound, periodBody)
    const loaded = vi.mocked(globalThis.fetch).getMockImplementation()
    vi.mocked(globalThis.fetch).mockImplementation((url, init) =>
      url.toString().includes('/period-standings')
        ? new Promise<Response>(() => {})
        : (loaded as typeof fetch)(url, init),
    )
    const { container } = renderWithQuery(
      <LeaderboardTab groupId="g1" currentUserId="u1" competitionType="league" />,
    )
    await waitFor(() => screen.getByText('Ana'))

    await userEvent.click(screen.getByRole('button', { name: 'Turno' }))

    const turnos = screen.getByRole('group', { name: 'Qual turno' })
    expect(within(turnos).getAllByRole('button').map((b) => b.textContent)).toEqual([
      '1º turno',
      '2º turno',
    ])
    expect(screen.getByText('Carregando recorte...')).toBeInTheDocument()
    expect(screen.queryByText('Ana')).not.toBeInTheDocument()
    expect(container.querySelectorAll('tbody tr')).toHaveLength(members.length)
  })

  it('enquanto o recorte do mês carrega, o seletor de mês fica no lugar, desabilitado', async () => {
    mockFetch(noRound, periodBody)
    const loaded = vi.mocked(globalThis.fetch).getMockImplementation()
    vi.mocked(globalThis.fetch).mockImplementation((url, init) =>
      url.toString().includes('/period-standings')
        ? new Promise<Response>(() => {})
        : (loaded as typeof fetch)(url, init),
    )
    renderWithQuery(
      <LeaderboardTab groupId="g1" currentUserId="u1" competitionType="league" />,
    )
    await waitFor(() => screen.getByText('Ana'))

    await userEvent.click(screen.getByRole('button', { name: 'Mês' }))

    expect(screen.getByRole('combobox', { name: 'Mês do recorte' })).toBeDisabled()
  })

  it('troca para o turno com ponto, mostra as rodadas do recorte e esconde a coluna da rodada', async () => {
    mockFetch(noRound, periodBody)
    renderWithQuery(<LeaderboardTab groupId="g1" currentUserId="u1" competitionType="league" />)
    await waitFor(() => screen.getByText('Ana'))

    await userEvent.click(screen.getByRole('button', { name: 'Turno' }))

    expect(screen.getByText('2º turno')).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByText('Pontos das rodadas 20 a 38.')).toBeInTheDocument()
    expect(screen.queryByRole('columnheader', { name: /rodada/ })).not.toBeInTheDocument()

    const pedro = rowOf('Pedro')
    expect(pedro.getByText('15')).toBeInTheDocument()
    expect(pedro.getByText('(você)')).toBeInTheDocument()
    expect(rowOf('Ana').getByText('9')).toBeInTheDocument()
    expect(mockTrackEvent).toHaveBeenCalledWith('click_leaderboard_periodo', { period: 'turno' })
  })

  it('troca para o 1º turno pelo seletor e mantém a escolha ao voltar do mês', async () => {
    mockFetch(noRound, periodBody)
    renderWithQuery(
      <LeaderboardTab groupId="g1" currentUserId="u1" competitionType="league" />,
    )
    await waitFor(() => screen.getByText('Ana'))
    await userEvent.click(screen.getByRole('button', { name: 'Turno' }))
    await waitFor(() => screen.getByText('2º turno'))

    await userEvent.click(screen.getByRole('button', { name: '1º turno' }))
    expect(screen.getByText('Pontos das rodadas 1 a 19.')).toBeInTheDocument()
    expect(rowOf('Ana').getByText('12')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Mês' }))
    await waitFor(() => screen.getByRole('combobox', { name: 'Mês do recorte' }))
    await userEvent.click(screen.getByRole('button', { name: 'Turno' }))

    expect(screen.getByText('Pontos das rodadas 1 a 19.')).toBeInTheDocument()
    expect(mockTrackEvent).toHaveBeenCalledWith('click_leaderboard_periodo', { period: 'turno-1' })
  })

  it('abre o mês mais recente e troca de mês pelo seletor', async () => {
    mockFetch(noRound, periodBody)
    renderWithQuery(
      <LeaderboardTab groupId="g1" currentUserId="u1" competitionType="league" />,
    )
    await waitFor(() => screen.getByText('Ana'))
    await userEvent.click(screen.getByRole('button', { name: 'Mês' }))

    const monthSelect = await screen.findByRole('combobox', { name: 'Mês do recorte' })
    expect(monthSelect).toHaveValue('2026-11')
    expect(rowOf('Pedro').getByText('10')).toBeInTheDocument()

    await userEvent.selectOptions(monthSelect, '2026-10')

    expect(rowOf('Ana').getByText('6')).toBeInTheDocument()
    expect(mockTrackEvent).toHaveBeenCalledWith('click_leaderboard_periodo', {
      period: '2026-10',
    })
  })

  it('volta para a temporada e devolve a tabela da temporada', async () => {
    mockFetch(noRound, periodBody)
    renderWithQuery(
      <LeaderboardTab groupId="g1" currentUserId="u1" competitionType="league" />,
    )
    await waitFor(() => screen.getByText('Ana'))
    await userEvent.click(screen.getByRole('button', { name: 'Turno' }))
    await waitFor(() => screen.getByText('2º turno'))

    await userEvent.click(screen.getByRole('button', { name: 'Temporada' }))

    expect(screen.queryByText(/turno/)).not.toBeInTheDocument()
    expect(rowOf('Pedro').getByText('20')).toBeInTheDocument()
    expect(mockTrackEvent).toHaveBeenCalledWith('click_leaderboard_periodo', {
      period: 'temporada',
    })
  })

  it('copa sem rodada linear não oferece Turno e explica por quê', async () => {
    mockFetch(noRound, periodBody)
    renderWithQuery(<LeaderboardTab groupId="g1" currentUserId="u1" competitionType="cup" />)
    await waitFor(() => screen.getByText('Ana'))

    const group = screen.getByRole('group', { name: 'Recorte do ranking' })
    expect(within(group).getAllByRole('button').map((b) => b.textContent)).toEqual([
      'Temporada',
      'Mês',
    ])
    expect(screen.queryByText('Sem turno: esta competição não tem rodadas corridas.')).not.toBeInTheDocument()

    await userEvent.click(within(group).getByRole('button', { name: 'Mês' }))
    expect(await screen.findByText('Sem turno: esta competição não tem rodadas corridas.')).toBeInTheDocument()
  })

  it('liga cuja resposta não traz turno explica no estado vazio, sem tabela', async () => {
    mockFetch(noRound, {
      turno: null,
      months: ['2026-11'],
      standings: {
        '2026-11': [{ user_id: 'u1', points: 10, exact_hits: 2 }],
      },
    })
    renderWithQuery(
      <LeaderboardTab groupId="g1" currentUserId="u1" competitionType="league" />,
    )
    await waitFor(() => screen.getByText('Ana'))

    await userEvent.click(screen.getByRole('button', { name: 'Turno' }))

    expect(
      await screen.findByText(
        'O turno aparece quando a tabela da competição tiver rodadas numeradas.',
      ),
    ).toBeInTheDocument()
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
  })

  it('grupo sem pontos ainda oferece Mês e explica no estado vazio', async () => {
    const zeroMembers = members.map((member) => ({ ...member, total_points: 0, exact_hits: 0 }))
    mockFetch(
      noRound,
      {
        turno: { cut_round: 19, last_round: 38 },
        months: [],
        standings: { 'turno-1': [], 'turno-2': [] },
      },
      zeroMembers,
    )
    renderWithQuery(
      <LeaderboardTab groupId="g1" currentUserId="u1" competitionType="league" />,
    )
    await waitFor(() => screen.getByText('Ana'))

    const group = screen.getByRole('group', { name: 'Recorte do ranking' })
    expect(within(group).getAllByRole('button').map((b) => b.textContent)).toEqual([
      'Temporada',
      'Turno',
      'Mês',
    ])

    await userEvent.click(screen.getByRole('button', { name: 'Mês' }))

    expect(
      await screen.findByText('Pontos por mês aparecem depois que os primeiros jogos forem pontuados.'),
    ).toBeInTheDocument()
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
  })

  it('erro ao carregar o recorte avisa e mantém o seletor, e a temporada continua acessível', async () => {
    mockFetch(noRound, new Error('falhou no recorte'))
    renderWithQuery(
      <LeaderboardTab groupId="g1" currentUserId="u1" competitionType="league" />,
    )
    await waitFor(() => screen.getByText('Ana'))
    await userEvent.click(screen.getByRole('button', { name: 'Turno' }))

    expect(
      await screen.findByText('Não foi possível carregar este recorte. Tente de novo mais tarde.'),
    ).toBeInTheDocument()
    expect(screen.queryByRole('table')).not.toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Temporada' }))
    expect(await screen.findByText('Ana')).toBeInTheDocument()
    expect(screen.queryByText(/Não foi possível carregar/)).not.toBeInTheDocument()
  })
  it('compartilhar ranking aparece só no recorte com ponto e registra o período', async () => {
    mockFetch(noRound, periodBody)
    renderWithQuery(
      <LeaderboardTab
        groupId="g1"
        currentUserId="u1"
        competitionType="league"
        groupName="Os Craques"
        shareLink="https://palpitae.com.br/grupo/abc"
      />,
    )
    await waitFor(() => screen.getByText('Ana'))
    expect(screen.queryByRole('button', { name: 'Compartilhar ranking' })).not.toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Mês' }))
    const share = await screen.findByRole('button', { name: 'Compartilhar ranking' })
    await userEvent.click(share)

    expect(mockTrackEvent).toHaveBeenCalledWith('click_leaderboard_compartilhar_periodo', {
      period: 'mes',
    })
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Não foi possível gerar a imagem neste navegador.',
    )

    await userEvent.click(screen.getByRole('button', { name: 'Turno' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Compartilhar ranking' }))
    expect(mockTrackEvent).toHaveBeenCalledWith('click_leaderboard_compartilhar_periodo', {
      period: 'turno-2',
    })
  })

  it('recorte zerado não oferece o card', async () => {
    mockFetch(noRound, {
      ...periodBody,
      standings: {
        ...periodBody.standings,
        '2026-11': [
          { user_id: 'u1', points: 0, exact_hits: 0 },
          { user_id: 'u2', points: 0, exact_hits: 0 },
        ],
      },
    })
    renderWithQuery(<LeaderboardTab groupId="g1" currentUserId="u1" competitionType="league" />)
    await waitFor(() => screen.getByText('Ana'))
    await userEvent.click(screen.getByRole('button', { name: 'Mês' }))

    expect(await screen.findByText('Nenhum jogo deste recorte foi pontuado ainda.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Compartilhar ranking' })).not.toBeInTheDocument()
  })
})
