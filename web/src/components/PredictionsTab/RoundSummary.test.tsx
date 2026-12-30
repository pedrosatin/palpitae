import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { renderWithQuery as render } from '../../test-utils'
import { makeMatch } from '../matchFixtures'
import type { Match, Prediction } from '../MatchCard/types'
import RoundSummary from './RoundSummary'
import { trackEvent } from '../../analytics/ga'
import buttonStyles from '../Button/Button.module.css'

vi.mock('../../analytics/ga', () => ({ trackEvent: vi.fn() }))

const mockRender = vi.fn()
const mockMilestoneRender = vi.fn()
const mockUnlikelyRender = vi.fn()
vi.mock('../../lib/roundShareCard', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/roundShareCard')>()),
  renderRoundShareCardBlob: (...args: unknown[]) => mockRender(...args),
}))
vi.mock('../../lib/milestoneShareCard', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/milestoneShareCard')>()),
  renderMilestoneShareCardBlob: (...args: unknown[]) => mockMilestoneRender(...args),
}))
vi.mock('../../lib/unlikelyExactShareCard', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/unlikelyExactShareCard')>()),
  renderUnlikelyExactShareCardBlob: (...args: unknown[]) => mockUnlikelyRender(...args),
}))

afterEach(() => {
  vi.restoreAllMocks()
  mockRender.mockReset()
  mockMilestoneRender.mockReset()
  mockUnlikelyRender.mockReset()
})

const members = [
  { user_id: 'me', display: 'Pedro Satin' },
  { user_id: 'u2', display: 'Bruno' },
  { user_id: 'u3', display: 'Carla' },
]

function done(id: string, home: number, away: number): Match {
  return makeMatch({ id, status: 'finished', home_score: home, away_score: away })
}

function own(matchId: string, home: number, away: number, points: number): Prediction {
  return {
    id: `p-${matchId}`,
    match_id: matchId,
    predicted_home_score: home,
    predicted_away_score: away,
    points_awarded: points,
    locked: 1,
    updated_at: '',
  }
}

function groupPick(userId: string, matchId: string, home: number, away: number, points: number) {
  return {
    user_id: userId,
    match_id: matchId,
    predicted_home_score: home,
    predicted_away_score: away,
    points_awarded: points,
  }
}

function mockGroupApi(
  predictions: unknown[],
  ok = true,
  roundStandings: {
    round: string | null
    standings: {
      user_id: string
      round_points: number
      position_change: number | null
      streak?: number
      exact_hits?: number
      exact_milestone?: number | null
      exact_milestones_crossed?: number[]
      unlikely_exact?: boolean
    }[]
  } = { round: '34', standings: [] },
) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = String(input)
    if (url.includes('/round-standings')) {
      return new Response(JSON.stringify(roundStandings), { status: 200 })
    }
    if (!ok) return new Response('{}', { status: 500 })
    return new Response(
      JSON.stringify({ self_user_id: 'me', members, predictions, open_pickers: {} }),
      { status: 200 },
    )
  })
}

function renderSummary(
  matches: Match[],
  mine: Prediction[],
  extras: {
    groupDataEnabled?: boolean
    inviteCode?: string
    publicId?: string
    isOwner?: boolean
    doubleMatchEnabled?: boolean
    pointsExact?: number
  } = {},
) {
  return render(
    <RoundSummary
      groupId="g1"
      groupName="Realidade do BR"
      roundLabel="Rodada 34"
      selectedRound="34"
      groupDataEnabled={extras.groupDataEnabled}
      roundMatches={matches}
      predictions={new Map(mine.map((p) => [p.match_id, p]))}
      pointsExact={extras.pointsExact ?? 3}
      inviteCode={extras.inviteCode}
      publicId={extras.publicId}
      isOwner={extras.isOwner}
      doubleMatchEnabled={extras.doubleMatchEnabled}
    />,
  )
}

const matches = [done('a', 2, 1), done('b', 0, 0), done('c', 1, 3)]

describe('RoundSummary', () => {
  it.each([3, 8])('leva a sequência %i da API ao resumo e ao cartão', async (streak) => {
    mockGroupApi([groupPick('me', 'a', 2, 1, 3)], true, {
      round: '34',
      standings: [{ user_id: 'me', round_points: 3, position_change: 0, streak }],
    })
    renderSummary(matches, [own('a', 2, 1, 3)])
    const label = `${streak} rodadas seguidas com pelo menos 80% dos jogos exigidos palpitados.`
    expect(await screen.findByText(label)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Compartilhar rodada' }))
    expect(mockRender).toHaveBeenCalledWith(expect.objectContaining({ streak }))
  })

  it.each([0, 1, 2])('omite a sequência %i abaixo do mínimo no resumo e no cartão', async (streak) => {
    mockGroupApi([groupPick('me', 'a', 2, 1, 3)], true, {
      round: '34',
      standings: [{ user_id: 'me', round_points: 3, position_change: 0, streak }],
    })
    renderSummary(matches, [own('a', 2, 1, 3)])
    await screen.findByRole('button', { name: 'Compartilhar rodada' })
    expect(screen.queryByText(/80%/)).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Compartilhar rodada' }))
    expect(mockRender).toHaveBeenCalledWith(expect.objectContaining({ streak: undefined }))
  })

  it('não atribui a sequência atual a um resumo histórico', async () => {
    mockGroupApi([groupPick('me', 'a', 2, 1, 3)], true, {
      round: '35',
      standings: [{ user_id: 'me', round_points: 3, position_change: 0, streak: 8 }],
    })
    renderSummary(matches, [own('a', 2, 1, 3)])
    await screen.findByRole('button', { name: 'Compartilhar rodada' })
    expect(screen.queryByText(/80%/)).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Compartilhar rodada' }))
    expect(mockRender).toHaveBeenCalledWith(expect.objectContaining({ streak: undefined }))
  })

  it('rodada encerrada mostra pontos, exatos, resultados certos e colocação', async () => {
    mockGroupApi([
      groupPick('me', 'a', 2, 1, 3),
      groupPick('me', 'b', 1, 1, 1),
      groupPick('u2', 'a', 1, 0, 1),
      groupPick('u2', 'b', 0, 0, 3),
      groupPick('u2', 'c', 0, 2, 1),
    ])
    renderSummary(matches, [own('a', 2, 1, 3), own('b', 1, 1, 1)])

    const region = screen.getByRole('region', { name: 'Resumo da rodada' })
    expect(region).toHaveTextContent(/4\s*pontos/)
    expect(region).toHaveTextContent(/1\s*placar exato/)
    expect(region).toHaveTextContent(/1\s*resultado certo/)
    expect(region).toHaveTextContent('1 jogo ficou sem palpite.')

    expect(await screen.findByText(/2º de 3/)).toBeInTheDocument()
    expect(
      screen.getByText('Bruno levou o título de rei da rodada, com 5 pontos.'),
    ).toBeInTheDocument()
    expect(
      screen.getByText('Carla ficou com a lanterna da rodada, com 0 pontos.'),
    ).toBeInTheDocument()
    expect(screen.getByText('Você e Bruno cravaram 2 placares exatos.')).toBeInTheDocument()
    expect(screen.queryByText(/ainda vale pontos/)).not.toBeInTheDocument()
  })

  it('mostra o estado sem cravada e omite lanterna quando todos empatam', async () => {
    mockGroupApi([
      groupPick('me', 'a', 1, 0, 1),
      groupPick('u2', 'a', 1, 0, 1),
      groupPick('u3', 'a', 1, 0, 1),
    ])
    renderSummary([done('a', 2, 1)], [own('a', 1, 0, 1)])
    expect(await screen.findByText(/1º de 3/)).toBeInTheDocument()
    expect(screen.queryByText(/lanterna/)).not.toBeInTheDocument()
    expect(screen.getByText('Ninguém cravou o placar nesta rodada.')).toBeInTheDocument()
  })

  it('grupo só de vencedor não diz que ninguém cravou quando alguém acertou o placar', async () => {
    mockGroupApi([groupPick('me', 'a', 2, 1, 1)])
    renderSummary([done('a', 2, 1)], [own('a', 2, 1, 1)], { pointsExact: 0 })
    expect(await screen.findByText(/1º de 3/)).toBeInTheDocument()
    expect(screen.queryByText(/cravou/i)).not.toBeInTheDocument()
  })

  it('indica carregamento do grupo enquanto a rodada inicial está pendente', () => {
    mockGroupApi([groupPick('me', 'a', 2, 1, 3)])
    renderSummary(matches, [own('a', 2, 1, 3)], { groupDataEnabled: false })
    expect(screen.getByRole('region', { name: 'Resumo da rodada' })).toHaveAttribute('aria-busy', 'true')
    const calls = vi.mocked(fetch).mock.calls
    const urls = calls.map(([request]) => (request instanceof Request ? request.url : request.toString()))
    expect(urls.some((url) => url.includes('/predictions/group'))).toBe(false)
  })

  it('reserva o lugar da colocação e do compartilhar enquanto o grupo carrega', async () => {
    mockGroupApi([groupPick('me', 'a', 2, 1, 3)])
    renderSummary(matches, [own('a', 2, 1, 3)])
    const region = screen.getByRole('region', { name: 'Resumo da rodada' })
    expect(region).toHaveAttribute('aria-busy', 'true')
    expect(region.querySelectorAll('[aria-hidden="true"]:not(svg)')).toHaveLength(6)

    await screen.findByRole('button', { name: 'Compartilhar rodada' })
    expect(region).not.toHaveAttribute('aria-busy')
    expect(region.querySelectorAll('[aria-hidden="true"]:not(svg)')).toHaveLength(0)
  })

  it('rodada com jogo adiado mostra o resumo parcial e o aviso', async () => {
    mockGroupApi([groupPick('me', 'a', 2, 1, 3)])
    renderSummary(
      [done('a', 2, 1), makeMatch({ id: 'p', status: 'scheduled', postponed: 1 })],
      [own('a', 2, 1, 3)],
    )
    expect(screen.getByText('1 jogo adiado ainda vale pontos.')).toBeInTheDocument()
    expect(await screen.findByText(/1º de 3/)).toBeInTheDocument()
  })

  it('empate no destaque lista os nomes', async () => {
    mockGroupApi([
      groupPick('me', 'a', 2, 1, 3),
      groupPick('u2', 'a', 2, 1, 3),
      groupPick('u3', 'a', 2, 1, 3),
    ])
    renderSummary([done('a', 2, 1)], [own('a', 2, 1, 3)])
    expect(
      await screen.findByText(
        'Você, Bruno e Carla dividiram o título de rei da rodada, com 3 pontos.',
      ),
    ).toBeInTheDocument()
  })

  it('rodada em andamento ou futura não mostra resumo nem busca o grupo', () => {
    const fetchSpy = mockGroupApi([])
    renderSummary([done('a', 1, 0), makeMatch({ id: 'b' })], [])
    expect(screen.queryByRole('region', { name: 'Resumo da rodada' })).not.toBeInTheDocument()
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('sem resposta do grupo mostra só os números próprios e esconde o cartão', async () => {
    mockGroupApi([], false)
    renderSummary([done('a', 2, 1)], [own('a', 2, 1, 3)])
    expect(screen.getByRole('region', { name: 'Resumo da rodada' })).toHaveTextContent(/3\s*pontos/)
    await waitFor(() => expect(globalThis.fetch).toHaveBeenCalled())
    expect(screen.queryByRole('button', { name: 'Compartilhar rodada' })).not.toBeInTheDocument()
  })

  it('comemora o jogo em dobro cravado de quem vê e leva ao cartão', async () => {
    mockGroupApi([{ ...groupPick('me', 'a', 2, 1, 3), multiplier: 2 }])
    renderSummary(matches, [{ ...own('a', 2, 1, 3), multiplier: 2 }])
    expect(
      await screen.findByText('Você cravou o jogo em dobro: Brasil 2 x 1 Argentina, 6 pontos.'),
    ).toBeInTheDocument()
    await userEvent.click(await screen.findByRole('button', { name: 'Compartilhar rodada' }))
    expect(mockRender).toHaveBeenCalledWith(
      expect.objectContaining({ doubledExactLine: 'BRA 2 x 1 ARG · 6 pontos' }),
    )
    expect(trackEvent).toHaveBeenCalledWith('click_resumo_rodada_compartilhar', {
      doubled_exact: 1,
    })
  })

  it('não comemora o dobro cravado de outro membro nem o próprio sem cravada', async () => {
    mockGroupApi([
      { ...groupPick('u2', 'a', 2, 1, 3), multiplier: 2 },
      { ...groupPick('me', 'a', 1, 0, 1), multiplier: 2 },
    ])
    renderSummary(matches, [{ ...own('a', 1, 0, 1), multiplier: 2 }])
    await userEvent.click(await screen.findByRole('button', { name: 'Compartilhar rodada' }))
    expect(screen.queryByText(/jogo em dobro/)).not.toBeInTheDocument()
    expect(mockRender).toHaveBeenCalledWith(expect.objectContaining({ doubledExactLine: null }))
    expect(trackEvent).toHaveBeenCalledWith('click_resumo_rodada_compartilhar', {
      doubled_exact: 0,
    })
  })

  it('grupo com o dobro desligado não comemora', async () => {
    mockGroupApi([{ ...groupPick('me', 'a', 2, 1, 3), multiplier: 2 }])
    renderSummary(matches, [{ ...own('a', 2, 1, 3), multiplier: 2 }], {
      doubleMatchEnabled: false,
    })
    await userEvent.click(await screen.findByRole('button', { name: 'Compartilhar rodada' }))
    expect(screen.queryByText(/jogo em dobro/)).not.toBeInTheDocument()
    expect(mockRender).toHaveBeenCalledWith(expect.objectContaining({ doubledExactLine: null }))
    expect(trackEvent).toHaveBeenCalledWith('click_resumo_rodada_compartilhar', {
      doubled_exact: 0,
    })
  })

  it('compartilha pelo menu nativo quando o aparelho aceita arquivo', async () => {
    mockGroupApi([groupPick('me', 'a', 2, 1, 3)])
    mockRender.mockResolvedValue(new Blob(['x'], { type: 'image/png' }))
    const share = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'canShare', { value: () => true, configurable: true })
    Object.defineProperty(navigator, 'share', { value: share, configurable: true })

    renderSummary([done('a', 2, 1)], [own('a', 2, 1, 3)])
    await userEvent.click(await screen.findByRole('button', { name: 'Compartilhar rodada' }))

    await waitFor(() => expect(share).toHaveBeenCalledTimes(1))
    const arg = share.mock.calls[0][0] as { files: File[]; text: string }
    expect(arg.files[0].name).toBe('palpitae-rodada-34.png')
    expect(arg.text).toContain('Fiz 3 pontos na rodada 34')

    Object.defineProperty(navigator, 'canShare', { value: undefined, configurable: true })
    Object.defineProperty(navigator, 'share', { value: undefined, configurable: true })
  })

  it('baixa a imagem quando não há menu nativo', async () => {
    mockGroupApi([groupPick('me', 'a', 2, 1, 3)])
    mockRender.mockResolvedValue(new Blob(['x'], { type: 'image/png' }))
    Object.defineProperty(navigator, 'canShare', { value: undefined, configurable: true })
    const create = vi.fn(() => 'blob:x')
    const revoke = vi.fn()
    Object.assign(URL, { createObjectURL: create, revokeObjectURL: revoke })
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})

    renderSummary([done('a', 2, 1)], [own('a', 2, 1, 3)])
    await userEvent.click(await screen.findByRole('button', { name: 'Compartilhar rodada' }))

    await waitFor(() => expect(click).toHaveBeenCalledTimes(1))
    expect(create).toHaveBeenCalled()
  })

  it('trocar jogos encerrados na mesma rodada reaproveita a resposta do grupo', async () => {
    const fetchSpy = mockGroupApi([groupPick('me', 'a', 2, 1, 3)])
    const mine = new Map([['a', own('a', 2, 1, 3)]])
    const props = {
      groupId: 'g1',
      roundLabel: 'Rodada 34',
      selectedRound: '34',
      predictions: mine,
      pointsExact: 3,
    }
    const { rerender } = render(<RoundSummary {...props} roundMatches={[done('a', 2, 1)]} />)
    await screen.findByRole('button', { name: 'Compartilhar rodada' })

    rerender(<RoundSummary {...props} roundLabel="Rodada 35" roundMatches={[done('b', 1, 1)]} />)
    rerender(<RoundSummary {...props} roundMatches={[done('a', 2, 1)]} />)
    await screen.findByRole('button', { name: 'Compartilhar rodada' })

    const groupCalls = fetchSpy.mock.calls.filter((call) =>
      String(call[0]).includes('/predictions/group'),
    )
    expect(groupCalls).toHaveLength(1)
  })

  it('destaca o marco só na rodada de referência e oferece o cartão com o link', async () => {
    mockGroupApi([groupPick('me', 'a', 2, 1, 3)], true, {
      round: '34',
      standings: [
        {
          user_id: 'me',
          round_points: 3,
          position_change: null,
          exact_hits: 5,
          exact_milestone: 5,
          exact_milestones_crossed: [5],
        },
      ],
    })

    renderSummary([done('a', 2, 1)], [own('a', 2, 1, 3)], {
      inviteCode: 'AAAA-BBBB',
      isOwner: true,
    })

    expect(
      await screen.findByText('Você cruzou o marco de 5 placares exatos neste grupo.'),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Compartilhar marco' })).toBeInTheDocument()
  })

  it('deixa um só botão principal quando marco e placar improvável aparecem juntos', async () => {
    mockGroupApi([groupPick('me', 'a', 2, 1, 3)], true, {
      round: '34',
      standings: [
        {
          user_id: 'me',
          round_points: 3,
          position_change: null,
          exact_hits: 5,
          exact_milestone: 5,
          exact_milestones_crossed: [5],
          unlikely_exact: true,
        },
      ],
    })

    renderSummary([done('a', 2, 1)], [own('a', 2, 1, 3)], {
      inviteCode: 'AAAA-BBBB',
      isOwner: true,
    })

    expect(await screen.findByRole('button', { name: 'Compartilhar marco' })).toHaveClass(
      buttonStyles.primary,
    )
    expect(screen.getByRole('button', { name: 'Compartilhar placar improvável' })).toHaveClass(
      buttonStyles.secondary,
    )
  })

  it('não redispara o destaque do marco quando a API não reporta cruzamento', async () => {
    mockGroupApi([groupPick('me', 'a', 2, 1, 3)], true, {
      round: '34',
      standings: [
        {
          user_id: 'me',
          round_points: 3,
          position_change: null,
          exact_hits: 6,
          exact_milestone: 5,
          exact_milestones_crossed: [],
        },
      ],
    })
    renderSummary([done('a', 2, 1)], [own('a', 2, 1, 3)])

    await screen.findByRole('button', { name: 'Compartilhar rodada' })
    expect(screen.queryByText(/cruzou o marco/)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Compartilhar marco' })).not.toBeInTheDocument()
  })

  it('destaca o placar improvável na rodada de referência e oferece o cartão', async () => {
    mockGroupApi([groupPick('me', 'a', 2, 1, 3)], true, {
      round: '34',
      standings: [
        {
          user_id: 'me',
          round_points: 3,
          position_change: null,
          unlikely_exact: true,
        },
      ],
    })

    renderSummary([done('a', 2, 1)], [own('a', 2, 1, 3)], {
      publicId: 'abcdef0123456789abcdef0123456789',
      isOwner: false,
    })

    expect(
      await screen.findByText(
        'Você cravou um placar improvável: no máximo 10% dos palpiteiros da competição acertaram.',
      ),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Compartilhar placar improvável' }),
    ).toBeInTheDocument()
  })

  it('não destaca placar improvável fora da rodada de referência', async () => {
    mockGroupApi([groupPick('me', 'a', 2, 1, 3)], true, {
      round: '33',
      standings: [
        {
          user_id: 'me',
          round_points: 3,
          position_change: null,
          unlikely_exact: true,
        },
      ],
    })
    renderSummary([done('a', 2, 1)], [own('a', 2, 1, 3)])

    await screen.findByRole('button', { name: 'Compartilhar rodada' })
    expect(screen.queryByText(/placar improvável/)).not.toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: 'Compartilhar placar improvável' }),
    ).not.toBeInTheDocument()
  })

  it('compartilha o placar improvável pelo menu nativo com o link do grupo', async () => {
    mockGroupApi([groupPick('me', 'a', 2, 1, 3)], true, {
      round: '34',
      standings: [
        {
          user_id: 'me',
          round_points: 3,
          position_change: null,
          unlikely_exact: true,
        },
      ],
    })
    mockUnlikelyRender.mockResolvedValue(new Blob(['u'], { type: 'image/png' }))
    const share = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'canShare', { value: () => true, configurable: true })
    Object.defineProperty(navigator, 'share', { value: share, configurable: true })

    renderSummary([done('a', 2, 1)], [own('a', 2, 1, 3)], {
      inviteCode: 'AAAA-BBBB',
      isOwner: true,
    })
    await userEvent.click(
      await screen.findByRole('button', { name: 'Compartilhar placar improvável' }),
    )

    await waitFor(() => expect(share).toHaveBeenCalledTimes(1))
    const arg = share.mock.calls[0][0] as { files: File[]; text: string }
    expect(arg.files[0].name).toBe('palpitae-placar-improvavel.png')
    const inviteUrl = `${window.location.origin}/convite/AAAA-BBBB`
    expect(arg.text).toContain(inviteUrl)
    expect(arg.text).toMatch(/^Cravei um placar improvável/)
    expect(mockUnlikelyRender.mock.calls[0][0]).toMatchObject({ groupLink: inviteUrl })

    Object.defineProperty(navigator, 'canShare', { value: undefined, configurable: true })
    Object.defineProperty(navigator, 'share', { value: undefined, configurable: true })
  })

  it('no download do placar improvável copia o link', async () => {
    mockGroupApi([groupPick('me', 'a', 2, 1, 3)], true, {
      round: '34',
      standings: [
        {
          user_id: 'me',
          round_points: 3,
          position_change: null,
          unlikely_exact: true,
        },
      ],
    })
    mockUnlikelyRender.mockResolvedValue(new Blob(['u'], { type: 'image/png' }))
    Object.defineProperty(navigator, 'canShare', { value: () => false, configurable: true })
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    })
    Object.assign(URL, {
      createObjectURL: vi.fn(() => 'blob:u'),
      revokeObjectURL: vi.fn(),
    })
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})

    renderSummary([done('a', 2, 1)], [own('a', 2, 1, 3)], {
      inviteCode: 'AAAA-BBBB',
      isOwner: true,
    })
    await userEvent.click(
      await screen.findByRole('button', { name: 'Compartilhar placar improvável' }),
    )

    const inviteUrl = `${window.location.origin}/convite/AAAA-BBBB`
    await waitFor(() => expect(click).toHaveBeenCalledTimes(1))
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining(inviteUrl))
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Imagem baixada e link copiado',
    )

    Object.defineProperty(navigator, 'canShare', { value: undefined, configurable: true })
  })

  it('avisa quando a geração do cartão do placar improvável falha', async () => {
    mockGroupApi([groupPick('me', 'a', 2, 1, 3)], true, {
      round: '34',
      standings: [
        {
          user_id: 'me',
          round_points: 3,
          position_change: null,
          unlikely_exact: true,
        },
      ],
    })
    mockUnlikelyRender.mockRejectedValue(new Error('canvas'))

    renderSummary([done('a', 2, 1)], [own('a', 2, 1, 3)])
    await userEvent.click(
      await screen.findByRole('button', { name: 'Compartilhar placar improvável' }),
    )

    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível gerar a imagem')
  })

  it('avisa quando a geração do cartão falha', async () => {
    mockGroupApi([groupPick('me', 'a', 2, 1, 3)])
    mockRender.mockRejectedValue(new Error('canvas'))

    renderSummary([done('a', 2, 1)], [own('a', 2, 1, 3)])
    await userEvent.click(await screen.findByRole('button', { name: 'Compartilhar rodada' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível gerar a imagem')
    expect(screen.getByRole('button', { name: 'Compartilhar rodada' })).toBeEnabled()
  })

  it('compartilha o marco pelo menu nativo e inclui a URL completa do convite', async () => {
    mockGroupApi([groupPick('me', 'a', 2, 1, 3)], true, {
      round: '34',
      standings: [
        {
          user_id: 'me',
          round_points: 3,
          position_change: null,
          exact_hits: 5,
          exact_milestone: 5,
          exact_milestones_crossed: [5],
        },
      ],
    })
    mockMilestoneRender.mockResolvedValue(new Blob(['m'], { type: 'image/png' }))
    const share = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'canShare', { value: () => true, configurable: true })
    Object.defineProperty(navigator, 'share', { value: share, configurable: true })

    renderSummary([done('a', 2, 1)], [own('a', 2, 1, 3)], {
      inviteCode: 'AAAA-BBBB',
      isOwner: true,
    })
    await userEvent.click(await screen.findByRole('button', { name: 'Compartilhar marco' }))

    await waitFor(() => expect(share).toHaveBeenCalledTimes(1))
    const arg = share.mock.calls[0][0] as { files: File[]; text: string }
    expect(arg.files[0].name).toBe('palpitae-marco-5-exatos.png')
    const inviteUrl = `${window.location.origin}/convite/AAAA-BBBB`
    expect(arg.text).toContain(inviteUrl)
    expect(arg.text).toMatch(/^Cruzei o marco/)
    expect(mockMilestoneRender.mock.calls[0][0]).toMatchObject({ groupLink: inviteUrl })

    Object.defineProperty(navigator, 'canShare', { value: undefined, configurable: true })
    Object.defineProperty(navigator, 'share', { value: undefined, configurable: true })
  })

  it('membro comum compartilha o placar improvável pelo link público /grupo/:publicId', async () => {
    const publicId = 'abcdef0123456789abcdef0123456789'
    mockGroupApi([groupPick('me', 'a', 2, 1, 3)], true, {
      round: '34',
      standings: [
        {
          user_id: 'me',
          round_points: 3,
          position_change: null,
          unlikely_exact: true,
        },
      ],
    })
    mockUnlikelyRender.mockResolvedValue(new Blob(['u'], { type: 'image/png' }))
    const share = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'canShare', { value: () => true, configurable: true })
    Object.defineProperty(navigator, 'share', { value: share, configurable: true })

    renderSummary([done('a', 2, 1)], [own('a', 2, 1, 3)], {
      inviteCode: 'AAAA-BBBB',
      publicId,
      isOwner: false,
    })
    await userEvent.click(
      await screen.findByRole('button', { name: 'Compartilhar placar improvável' }),
    )

    await waitFor(() => expect(share).toHaveBeenCalledTimes(1))
    const arg = share.mock.calls[0][0] as { files: File[]; text: string }
    const groupUrl = `${window.location.origin}/grupo/${publicId}`
    expect(arg.files[0].name).toBe('palpitae-placar-improvavel.png')
    expect(arg.text).toContain(groupUrl)
    expect(arg.text).toContain('no máximo 10%')
    expect(arg.text).not.toContain('AAAA-BBBB')
    expect(arg.text).not.toContain('/convite/')
    expect(mockUnlikelyRender.mock.calls[0][0]).toMatchObject({ groupLink: groupUrl })

    Object.defineProperty(navigator, 'canShare', { value: undefined, configurable: true })
    Object.defineProperty(navigator, 'share', { value: undefined, configurable: true })
  })

  it('membro comum compartilha o link público e nunca o código de convite', async () => {
    const publicId = 'abcdef0123456789abcdef0123456789'
    mockGroupApi([groupPick('me', 'a', 2, 1, 3)], true, {
      round: '34',
      standings: [
        {
          user_id: 'me',
          round_points: 3,
          position_change: null,
          exact_hits: 5,
          exact_milestone: 5,
          exact_milestones_crossed: [5],
        },
      ],
    })
    mockMilestoneRender.mockResolvedValue(new Blob(['m'], { type: 'image/png' }))
    const share = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'canShare', { value: () => true, configurable: true })
    Object.defineProperty(navigator, 'share', { value: share, configurable: true })

    renderSummary([done('a', 2, 1)], [own('a', 2, 1, 3)], {
      inviteCode: 'AAAA-BBBB',
      publicId,
      isOwner: false,
    })
    await userEvent.click(await screen.findByRole('button', { name: 'Compartilhar marco' }))

    await waitFor(() => expect(share).toHaveBeenCalledTimes(1))
    const arg = share.mock.calls[0][0] as { files: File[]; text: string }
    const groupUrl = `${window.location.origin}/grupo/${publicId}`
    expect(arg.text).toContain(groupUrl)
    expect(arg.text).not.toContain('AAAA-BBBB')
    expect(arg.text).not.toContain('/convite/')
    expect(mockMilestoneRender.mock.calls[0][0]).toMatchObject({ groupLink: groupUrl })

    Object.defineProperty(navigator, 'canShare', { value: undefined, configurable: true })
    Object.defineProperty(navigator, 'share', { value: undefined, configurable: true })
  })

  it('no download do marco copia o link e confirma de forma acessível', async () => {
    mockGroupApi([groupPick('me', 'a', 2, 1, 3)], true, {
      round: '34',
      standings: [
        {
          user_id: 'me',
          round_points: 3,
          position_change: null,
          exact_hits: 5,
          exact_milestone: 5,
          exact_milestones_crossed: [5],
        },
      ],
    })
    mockMilestoneRender.mockResolvedValue(new Blob(['m'], { type: 'image/png' }))
    Object.defineProperty(navigator, 'canShare', { value: () => false, configurable: true })
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    })
    Object.assign(URL, {
      createObjectURL: vi.fn(() => 'blob:m'),
      revokeObjectURL: vi.fn(),
    })
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})

    renderSummary([done('a', 2, 1)], [own('a', 2, 1, 3)], {
      inviteCode: 'AAAA-BBBB',
      isOwner: true,
    })
    await userEvent.click(await screen.findByRole('button', { name: 'Compartilhar marco' }))

    const inviteUrl = `${window.location.origin}/convite/AAAA-BBBB`
    await waitFor(() => expect(click).toHaveBeenCalledTimes(1))
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining(inviteUrl))
    expect(writeText.mock.calls[0][0]).toMatch(/^Cruzei o marco/)
    expect(mockMilestoneRender.mock.calls[0][0]).toMatchObject({ groupLink: inviteUrl })
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Imagem baixada e link copiado',
    )

    Object.defineProperty(navigator, 'canShare', { value: undefined, configurable: true })
  })

  it('no download sem clipboard mostra o link para copiar', async () => {
    mockGroupApi([groupPick('me', 'a', 2, 1, 3)], true, {
      round: '34',
      standings: [
        {
          user_id: 'me',
          round_points: 3,
          position_change: null,
          exact_hits: 5,
          exact_milestone: 5,
          exact_milestones_crossed: [5],
        },
      ],
    })
    mockMilestoneRender.mockResolvedValue(new Blob(['m'], { type: 'image/png' }))
    Object.defineProperty(navigator, 'canShare', { value: () => false, configurable: true })
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: vi.fn().mockRejectedValue(new Error('denied')) },
      configurable: true,
    })
    Object.assign(URL, {
      createObjectURL: vi.fn(() => 'blob:m'),
      revokeObjectURL: vi.fn(),
    })
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})

    renderSummary([done('a', 2, 1)], [own('a', 2, 1, 3)], {
      inviteCode: 'AAAA-BBBB',
      isOwner: true,
    })
    await userEvent.click(await screen.findByRole('button', { name: 'Compartilhar marco' }))

    const inviteUrl = `${window.location.origin}/convite/AAAA-BBBB`
    const status = await screen.findByRole('status')
    expect(status).toHaveTextContent('Imagem baixada. Copie o link:')
    expect(status.querySelector('a')).toHaveAttribute('href', inviteUrl)

    Object.defineProperty(navigator, 'canShare', { value: undefined, configurable: true })
  })

  it('avisa quando a geração do cartão do marco falha', async () => {
    mockGroupApi([groupPick('me', 'a', 2, 1, 3)], true, {
      round: '34',
      standings: [
        {
          user_id: 'me',
          round_points: 3,
          position_change: null,
          exact_hits: 5,
          exact_milestone: 5,
          exact_milestones_crossed: [5],
        },
      ],
    })
    mockMilestoneRender.mockRejectedValue(new Error('canvas'))

    renderSummary([done('a', 2, 1)], [own('a', 2, 1, 3)])
    await userEvent.click(await screen.findByRole('button', { name: 'Compartilhar marco' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível gerar a imagem')
    expect(screen.getByRole('button', { name: 'Compartilhar marco' })).toBeEnabled()
  })

  it('rótulos no singular quando há 1 ponto, 1 exato e 1 acerto', async () => {
    mockGroupApi([groupPick('me', 'a', 2, 1, 3)])
    renderSummary([done('a', 2, 1)], [own('a', 2, 1, 3)])

    const region = screen.getByRole('region', { name: 'Resumo da rodada' })
    expect(region).toHaveTextContent(/3\s*pontos/)
    expect(region).toHaveTextContent(/1\s*placar exato/)
    expect(await screen.findByText(/1º de 3/)).toBeInTheDocument()
  })

  describe('acordeon', () => {
    const groupPicks = [
      groupPick('me', 'a', 2, 1, 3),
      groupPick('me', 'b', 1, 1, 1),
      groupPick('u2', 'a', 1, 0, 1),
      groupPick('u2', 'b', 0, 0, 3),
      groupPick('u2', 'c', 0, 2, 1),
    ]
    const toggle = () => screen.getByRole('button', { name: /^Resumo da rodada/ })
    const body = () => document.getElementById(toggle().getAttribute('aria-controls') ?? '')

    it('nasce fechado, com o rei e as cravadas numa linha só no cabeçalho', async () => {
      mockGroupApi(groupPicks)
      renderSummary(matches, [own('a', 2, 1, 3), own('b', 1, 1, 1)])

      expect(toggle()).toHaveAttribute('aria-expanded', 'false')
      expect(toggle()).toHaveTextContent('Você fez 4 pontos')
      await waitFor(() => expect(toggle()).toHaveTextContent('Rei: Bruno, 2 cravaram'))
      expect(body()).toHaveAttribute('data-collapsed', 'true')
      expect(body()).toHaveTextContent('Carla ficou com a lanterna da rodada')
    })

    it('o toque no cabeçalho abre e fecha o corpo', async () => {
      mockGroupApi(groupPicks)
      renderSummary(matches, [own('a', 2, 1, 3), own('b', 1, 1, 1)])
      await screen.findByRole('button', { name: 'Compartilhar rodada' })

      await userEvent.click(toggle())
      expect(toggle()).toHaveAttribute('aria-expanded', 'true')
      await waitFor(() => expect(body()).not.toHaveAttribute('data-collapsed'))
      expect(trackEvent).toHaveBeenCalledWith('click_resumo_rodada_expandir', { expanded: 1 })

      await userEvent.click(toggle())
      expect(toggle()).toHaveAttribute('aria-expanded', 'false')
      await waitFor(() => expect(body()).toHaveAttribute('data-collapsed', 'true'))
    })

    it('compartilha do cabeçalho sem abrir o corpo, com o dobro cravado no corpo', async () => {
      mockGroupApi([{ ...groupPick('me', 'a', 2, 1, 3), multiplier: 2 }])
      renderSummary(matches, [{ ...own('a', 2, 1, 3), multiplier: 2 }])

      expect(body()).toHaveTextContent('Você cravou o jogo em dobro')
      await userEvent.click(await screen.findByRole('button', { name: 'Compartilhar rodada' }))
      expect(toggle()).toHaveAttribute('aria-expanded', 'false')
      expect(mockRender).toHaveBeenCalledWith(
        expect.objectContaining({ doubledExactLine: 'BRA 2 x 1 ARG · 6 pontos' }),
      )
      expect(trackEvent).toHaveBeenCalledWith('click_resumo_rodada_compartilhar', {
        doubled_exact: 1,
      })
    })
  })

  describe('escopo por rodada', () => {
    const requestUrl = (input: unknown): string => {
      if (typeof input === 'string') return input
      if (input instanceof URL) return input.href
      return (input as Request).url
    }

    it('busca /predictions/group com round igual ao match.round carregado', async () => {
      const fetchSpy = mockGroupApi([groupPick('me', 'a', 2, 1, 3)])
      renderSummary(
        [
          makeMatch({ id: 'a', round: '34', status: 'finished', home_score: 2, away_score: 1 }),
          makeMatch({ id: 'b', round: '34', status: 'finished', home_score: 0, away_score: 0 }),
        ],
        [own('a', 2, 1, 3)],
      )
      await screen.findByRole('button', { name: 'Compartilhar rodada' })

      const groupUrls = fetchSpy.mock.calls
        .map((call) => requestUrl(call[0]))
        .filter((url) => url.includes('/predictions/group'))
      expect(groupUrls).toHaveLength(1)
      const parsed = new URL(groupUrls[0], 'http://localhost')
      expect(parsed.searchParams.get('group_id')).toBe('g1')
      expect(parsed.searchParams.get('round')).toBe('34')
    })

    it('inclui round no resumo parcial com jogo adiado', async () => {
      const fetchSpy = mockGroupApi([groupPick('me', 'a', 2, 1, 3)])
      renderSummary(
        [
          makeMatch({ id: 'a', round: '35', status: 'finished', home_score: 2, away_score: 1 }),
          makeMatch({ id: 'p', round: '35', status: 'scheduled', postponed: 1 }),
        ],
        [own('a', 2, 1, 3)],
      )
      await screen.findByRole('button', { name: 'Compartilhar rodada' })

      const groupUrls = fetchSpy.mock.calls
        .map((call) => requestUrl(call[0]))
        .filter((url) => url.includes('/predictions/group'))
      expect(groupUrls).toHaveLength(1)
      expect(new URL(groupUrls[0], 'http://localhost').searchParams.get('round')).toBe('35')
    })

    it('omite round quando os jogos misturam rodadas diferentes', async () => {
      const fetchSpy = mockGroupApi([groupPick('me', 'a', 2, 1, 3)])
      renderSummary(
        [
          makeMatch({ id: 'a', round: '34', status: 'finished', home_score: 2, away_score: 1 }),
          makeMatch({ id: 'b', round: '35', status: 'finished', home_score: 0, away_score: 0 }),
        ],
        [own('a', 2, 1, 3)],
      )
      await screen.findByRole('button', { name: 'Compartilhar rodada' })

      const groupUrls = fetchSpy.mock.calls
        .map((call) => requestUrl(call[0]))
        .filter((url) => url.includes('/predictions/group'))
      expect(groupUrls).toHaveLength(1)
      expect(new URL(groupUrls[0], 'http://localhost').searchParams.has('round')).toBe(false)
    })

    it('ao trocar entre rodadas encerradas diferentes busca cada uma e reaproveita cache', async () => {
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
        const url = new URL(requestUrl(input), 'http://localhost')
        if (url.pathname.includes('/round-standings')) {
          return new Response(JSON.stringify({ round: '35', standings: [] }), { status: 200 })
        }
        const round = url.searchParams.get('round')
        const predictions =
          round === '34'
            ? [groupPick('me', 'r34-a', 2, 1, 3), groupPick('u2', 'r34-a', 0, 0, 0)]
            : [groupPick('me', 'r35-a', 0, 0, 0), groupPick('u2', 'r35-a', 1, 0, 3)]
        return new Response(
          JSON.stringify({ self_user_id: 'me', members, predictions, open_pickers: {} }),
          { status: 200 },
        )
      })
      const baseProps = {
        groupId: 'g1',
        pointsExact: 3,
      }
      const r34 = [
        makeMatch({ id: 'r34-a', round: '34', status: 'finished', home_score: 2, away_score: 1 }),
      ]
      const r35 = [
        makeMatch({ id: 'r35-a', round: '35', status: 'finished', home_score: 1, away_score: 0 }),
      ]

      const { rerender } = render(
        <RoundSummary
          {...baseProps}
          roundLabel="Rodada 34"
          selectedRound="34"
          roundMatches={r34}
          predictions={new Map([['r34-a', own('r34-a', 2, 1, 3)]])}
        />,
      )
      expect(await screen.findByText(/1º de 3/)).toBeInTheDocument()

      rerender(
        <RoundSummary
          {...baseProps}
          roundLabel="Rodada 35"
          selectedRound="35"
          roundMatches={r35}
          predictions={new Map([['r35-a', own('r35-a', 0, 0, 0)]])}
        />,
      )
      expect(await screen.findByText(/2º de 3/)).toBeInTheDocument()

      rerender(
        <RoundSummary
          {...baseProps}
          roundLabel="Rodada 34"
          selectedRound="34"
          roundMatches={r34}
          predictions={new Map([['r34-a', own('r34-a', 2, 1, 3)]])}
        />,
      )
      expect(await screen.findByText(/1º de 3/)).toBeInTheDocument()

      const groupRounds = fetchSpy.mock.calls
        .map((call) => requestUrl(call[0]))
        .filter((url) => url.includes('/predictions/group'))
        .map((url) => new URL(url, 'http://localhost').searchParams.get('round'))
      expect(groupRounds).toEqual(['34', '35'])
    })

    it('mantém paridade com API antiga que ignora ?round= e devolve a temporada inteira', async () => {
      const fetchSpy = mockGroupApi([
        groupPick('me', 'r33-a', 2, 1, 3),
        groupPick('u2', 'r34-a', 2, 1, 3),
        groupPick('me', 'r34-a', 1, 0, 1),
        groupPick('u3', 'r35-a', 2, 1, 3),
      ])
      renderSummary(
        [makeMatch({ id: 'r34-a', round: '34', status: 'finished', home_score: 2, away_score: 1 })],
        [own('r34-a', 1, 0, 1)],
      )
      expect(await screen.findByText(/2º de 3/)).toBeInTheDocument()
      expect(
        screen.getByText('Bruno levou o título de rei da rodada, com 3 pontos.'),
      ).toBeInTheDocument()

      const groupUrls = fetchSpy.mock.calls
        .map((call) => requestUrl(call[0]))
        .filter((url) => url.includes('/predictions/group'))
      expect(groupUrls).toHaveLength(1)
      expect(new URL(groupUrls[0], 'http://localhost').searchParams.get('round')).toBe('34')
    })

    it('recupera palpites após atualização da lista mudar a rodada do jogo encerrado', async () => {
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
        const url = new URL(requestUrl(input), 'http://localhost')
        if (url.pathname.includes('/round-standings')) {
          return new Response(JSON.stringify({ round: '35', standings: [] }), { status: 200 })
        }
        const round = url.searchParams.get('round')
        const predictions =
          round === '35'
            ? [groupPick('me', 'moved-a', 2, 1, 3), groupPick('u2', 'moved-a', 0, 0, 0)]
            : []
        return new Response(
          JSON.stringify({ self_user_id: 'me', members, predictions, open_pickers: {} }),
          { status: 200 },
        )
      })
      const baseProps = {
        groupId: 'g1',
        pointsExact: 3,
        predictions: new Map([['moved-a', own('moved-a', 2, 1, 3)]]),
      }
      const { rerender } = render(
        <RoundSummary
          {...baseProps}
          roundLabel="Rodada 34"
          selectedRound="34"
          roundMatches={[
            makeMatch({
              id: 'moved-a',
              round: '34',
              status: 'finished',
              home_score: 2,
              away_score: 1,
            }),
          ]}
        />,
      )
      await screen.findByText('Ninguém cravou o placar nesta rodada.')

      rerender(
        <RoundSummary
          {...baseProps}
          roundLabel="Rodada 35"
          selectedRound="35"
          roundMatches={[
            makeMatch({
              id: 'moved-a',
              round: '35',
              status: 'finished',
              home_score: 2,
              away_score: 1,
            }),
          ]}
        />,
      )
      expect(await screen.findByText(/1º de 3/)).toBeInTheDocument()
      expect(screen.getByText('Você cravou 1 placar exato.')).toBeInTheDocument()

      const groupRounds = fetchSpy.mock.calls
        .map((call) => requestUrl(call[0]))
        .filter((url) => url.includes('/predictions/group'))
        .map((url) => new URL(url, 'http://localhost').searchParams.get('round'))
      expect(groupRounds).toEqual(['34', '35'])
    })
  })
})
