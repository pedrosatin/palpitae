import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { trackEvent } from '../../analytics/ga'
import type { DoubleMatchPick } from '../../lib/doubleMatch'
import { renderWithQuery as render } from '../../test-utils'
import { makeMatch } from '../matchFixtures'
import type { Match, Prediction } from '../MatchCard/types'
import PredictionsTab from './PredictionsTab'

vi.mock('../../analytics/ga', () => ({ trackEvent: vi.fn() }))

afterEach(() => {
  localStorage.clear()
  vi.restoreAllMocks()
  vi.mocked(trackEvent).mockClear()
})

const m1 = makeMatch({ id: 'm1', home_team_name: 'Flamengo', away_team_name: 'Palmeiras' })
const m2 = makeMatch({ id: 'm2', home_team_name: 'Corinthians', away_team_name: 'Bahia' })

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

type Call = { method: string; url: URL; body: unknown }

function setupApi(
  matches: Match[],
  picks: DoubleMatchPick[] = [],
  { predictions = [] as Prediction[], writeStatus = 200, writeError = '' } = {},
) {
  const writes: Call[] = []
  const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = new URL(input.toString(), 'http://x')
    const method = init?.method ?? 'GET'
    if (url.pathname.endsWith('/matches')) return json({ matches, default_round: '1' })
    if (url.pathname.endsWith('/predictions/double')) {
      if (method === 'GET') return json({ double_matches: picks })
      writes.push({
        method,
        url,
        body: init?.body ? JSON.parse(init.body as string) : undefined,
      })
      return writeStatus === 200 ? json({ ok: true }) : json({ error: writeError }, writeStatus)
    }
    if (url.pathname.endsWith('/predictions')) return json({ predictions })
    if (url.pathname.endsWith('/groups')) return json({ groups: [] })
    throw new Error(`Unexpected fetch: ${url.pathname}`)
  })
  return { writes, fetchSpy }
}

function renderTab(props: { doubleMatchEnabled?: boolean } = {}) {
  return render(<PredictionsTab groupId="g1" competitionId="c1" userId="u1" {...props} />)
}

const game = (home: string) => screen.getByRole('group', { name: new RegExp(`^${home} contra`) })
const picker = () => screen.findByRole('combobox', { name: 'Jogo em dobro da rodada' })
const isDoubled = (home: string) =>
  screen.queryByRole('group', { name: new RegExp(`^${home} contra .*jogo em dobro$`) }) !== null

describe('PredictionsTab: jogo em dobro', () => {
  it('escolhe o jogo em dobro e marca o card', async () => {
    const { writes } = setupApi([m1, m2])
    const user = userEvent.setup()
    renderTab()

    expect(await screen.findByText(/Um jogo da rodada vale o dobro dos pontos/)).toBeVisible()
    await user.selectOptions(await picker(), 'm1')

    expect(writes).toEqual([
      expect.objectContaining({ method: 'PUT', body: { group_id: 'g1', match_id: 'm1' } }),
    ])
    await waitFor(() => expect(isDoubled('Flamengo')).toBe(true))
    expect(isDoubled('Corinthians')).toBe(false)
    expect(within(game('Flamengo')).getByText('×2')).toBeInTheDocument()
    expect(await picker()).toHaveValue('m1')
    expect(trackEvent).toHaveBeenCalledWith('click_matchcard_jogo_em_dobro', {
      match_id: 'm1',
      action: 'escolher',
    })
  })

  it('troca o jogo em dobro para outro jogo aberto da rodada', async () => {
    const { writes } = setupApi([m1, m2], [{ round: '1', match_id: 'm1', locked: false }])
    const user = userEvent.setup()
    renderTab()

    await waitFor(() => expect(isDoubled('Flamengo')).toBe(true))
    await user.selectOptions(await picker(), 'm2')

    expect(writes.at(-1)).toMatchObject({ method: 'PUT', body: { match_id: 'm2' } })
    await waitFor(() => expect(isDoubled('Corinthians')).toBe(true))
    expect(isDoubled('Flamengo')).toBe(false)
    expect(trackEvent).toHaveBeenCalledWith('click_matchcard_jogo_em_dobro', {
      match_id: 'm2',
      action: 'trocar',
    })
  })

  it('escolher "Nenhum" tira a escolha', async () => {
    const { writes } = setupApi([m1, m2], [{ round: '1', match_id: 'm1', locked: false }])
    const user = userEvent.setup()
    renderTab()

    await waitFor(() => expect(isDoubled('Flamengo')).toBe(true))
    await user.selectOptions(await picker(), '')

    expect(writes.at(-1)?.method).toBe('DELETE')
    expect(writes.at(-1)?.url.searchParams.get('match_id')).toBe('m1')
    await waitFor(() => expect(isDoubled('Flamengo')).toBe(false))
  })

  it('com o jogo escolhido já começado, a escolha trava e some o seletor', async () => {
    const started = makeMatch({
      id: 'm1',
      home_team_name: 'Flamengo',
      away_team_name: 'Palmeiras',
      status: 'live',
      start_time: new Date(Date.now() - 600_000).toISOString(),
    })
    setupApi([started, m2], [{ round: '1', match_id: 'm1', locked: true }])
    renderTab()

    expect(await screen.findByText(/o jogo já começou/)).toBeVisible()
    expect(screen.getByText('Flamengo × Palmeiras')).toBeInTheDocument()
    expect(screen.queryByRole('combobox', { name: 'Jogo em dobro da rodada' })).toBeNull()
    expect(within(game('Flamengo')).getByTitle('Jogo em dobro, travado')).toBeInTheDocument()
  })

  it('jogo já começado sem escolha não entra nas opções', async () => {
    const started = makeMatch({
      id: 'm1',
      home_team_name: 'Flamengo',
      away_team_name: 'Palmeiras',
      status: 'live',
      start_time: new Date(Date.now() - 600_000).toISOString(),
    })
    setupApi([started, m2])
    renderTab()

    const select = await picker()
    expect(within(select).queryByRole('option', { name: 'Flamengo × Palmeiras' })).toBeNull()
    expect(within(select).getByRole('option', { name: 'Corinthians × Bahia' })).toBeInTheDocument()
  })

  it('recusa do servidor mostra o erro e não marca o card', async () => {
    setupApi([m1, m2], [], {
      writeStatus: 422,
      writeError: 'Jogo em dobro travado: o jogo já começou',
    })
    const user = userEvent.setup()
    renderTab()

    await user.selectOptions(await picker(), 'm1')

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Jogo em dobro travado: o jogo já começou',
    )
    expect(isDoubled('Flamengo')).toBe(false)
  })

  it('jogo encerrado em dobro soma o dobro do total no card', async () => {
    const finished = makeMatch({
      id: 'm1',
      home_team_name: 'Flamengo',
      away_team_name: 'Palmeiras',
      status: 'finished',
      home_score: 2,
      away_score: 1,
    })
    setupApi([finished, m2], [{ round: '1', match_id: 'm1', locked: true }], {
      predictions: [
        {
          id: 'p1',
          match_id: 'm1',
          predicted_home_score: 2,
          predicted_away_score: 1,
          points_awarded: 3,
          penalty_points: 0,
          classified_points: 0,
          multiplier: 2,
          locked: 1,
          updated_at: '',
        },
      ],
    })
    renderTab()

    expect(await within(await waitFor(() => game('Flamengo'))).findByText(/6 pontos/)).toBeVisible()
    expect(within(game('Flamengo')).getByText(/×2 em dobro\)/)).toBeInTheDocument()
  })

  it('grupo com o dobro desligado não mostra o seletor nem marca o card', async () => {
    setupApi([m1, m2], [{ round: '1', match_id: 'm1', locked: false }])
    renderTab({ doubleMatchEnabled: false })

    await waitFor(() => expect(game('Flamengo')).toBeInTheDocument())
    expect(screen.queryByRole('combobox', { name: 'Jogo em dobro da rodada' })).toBeNull()
    expect(screen.queryByText(/Um jogo da rodada vale o dobro dos pontos/)).toBeNull()
    expect(isDoubled('Flamengo')).toBe(false)
    expect(screen.queryByTitle('Jogo em dobro')).toBeNull()
  })

  it('com cache quente do dobro ligado, desligar esconde o seletor sem nova busca', async () => {
    const { fetchSpy } = setupApi([m1, m2], [{ round: '1', match_id: 'm1', locked: false }])
    const first = render(<PredictionsTab groupId="g1" competitionId="c1" userId="u1" />)

    await waitFor(() => expect(isDoubled('Flamengo')).toBe(true))
    const fetchesUntilNow = fetchSpy.mock.calls.length

    first.rerender(<PredictionsTab groupId="g1" competitionId="c1" userId="u1" doubleMatchEnabled={false} />)

    expect(game('Flamengo')).toBeInTheDocument()
    expect(screen.queryByRole('combobox', { name: 'Jogo em dobro da rodada' })).toBeNull()
    expect(isDoubled('Flamengo')).toBe(false)
    expect(screen.queryByTitle('Jogo em dobro')).toBeNull()
    expect(fetchSpy.mock.calls.length).toBe(fetchesUntilNow)
  })
})
