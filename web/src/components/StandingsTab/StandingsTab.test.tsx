import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import * as ga from '../../analytics/ga'
import StandingsTab, {
  FORM_SIZE,
  GENERAL_RANKING,
  LEAGUE,
  computeStandings,
  isGeneralRanking,
  isLeagueTable,
  isStandingsTabEligible,
  standingsBucket,
} from './StandingsTab'
import { type Match } from '../MatchCard/types'
import { readStandingsDraftShare } from '../../lib/standingsDraftShare'
import { readStandingsDraft, standingsDraftKey } from '../../lib/standingsDraftStorage'
import { groupPredictionsQueryKey, invalidateGroupPredictions } from '../../lib/groupPredictions'
import { renderWithQuery as render } from '../../test-utils'

vi.mock('../../analytics/ga', () => ({ trackEvent: vi.fn() }))
const mockTrackEvent = vi.mocked(ga.trackEvent)

function makeMatch(overrides: Partial<Match> = {}): Match {
  const status = overrides.status ?? 'scheduled'
  const defaultStartTime =
    status === 'scheduled'
      ? new Date(Date.now() + 3_600_000).toISOString()
      : new Date(Date.now() - 3_600_000).toISOString()
  return {
    id: 'm1',
    start_time: defaultStartTime,
    status,
    home_score: null,
    away_score: null,
    phase: 'group',
    round: '1',
    round_label: 'Rodada 1',
    group_name: 'A',
    home_team_id: 'bra',
    home_team_name: 'Brasil',
    home_team_short_name: 'BRA',
    home_team_logo: '/bra.png',
    away_team_id: 'arg',
    away_team_name: 'Argentina',
    away_team_short_name: 'ARG',
    away_team_logo: '/arg.png',
    ...overrides,
  }
}

function mockFetch(matches: Match[]) {
  vi.spyOn(globalThis, 'fetch').mockImplementation((url) => {
    const u = url.toString()
    if (u.includes('/matches')) {
      return Promise.resolve({
        ok: true,
        json: async () => ({ matches, default_round: null }),
      } as Response)
    }
    return Promise.reject(new Error(`Unexpected fetch: ${u}`))
  })
}

describe('isLeagueTable', () => {
  it('returns true for the LEAGUE constant', () => {
    expect(isLeagueTable(LEAGUE)).toBe(true)
  })

  it('returns false for other strings', () => {
    expect(isLeagueTable('A')).toBe(false)
    expect(isLeagueTable('Group B')).toBe(false)
    expect(isLeagueTable('league')).toBe(false)
    expect(isLeagueTable(GENERAL_RANKING)).toBe(false)
  })
})

describe('isGeneralRanking', () => {
  it('returns true only for the GENERAL_RANKING sentinel', () => {
    expect(isGeneralRanking(GENERAL_RANKING)).toBe(true)
    expect(isGeneralRanking(LEAGUE)).toBe(false)
    expect(isGeneralRanking('B')).toBe(false)
  })
})

describe('isStandingsTabEligible', () => {
  it('allows every league regardless of competition_code', () => {
    expect(isStandingsTabEligible('league', null)).toBe(true)
    expect(isStandingsTabEligible('league', 'BSA')).toBe(true)
    expect(isStandingsTabEligible('league', 'bra.camp.gaucho')).toBe(true)
  })

  it('allows only regional cups with known canonical codes', () => {
    expect(isStandingsTabEligible('cup', 'bra.camp.gaucho')).toBe(true)
    expect(isStandingsTabEligible('cup', 'bra.camp.carioca')).toBe(true)
    expect(isStandingsTabEligible('cup', 'bra.camp.paulista')).toBe(true)
    expect(isStandingsTabEligible('cup', 'bra.copa_do_brazil')).toBe(false)
    expect(isStandingsTabEligible('cup', 'conmebol.libertadores')).toBe(false)
    expect(isStandingsTabEligible('cup', null)).toBe(false)
  })

  it('rejects null/unknown competition_type', () => {
    expect(isStandingsTabEligible(null, 'bra.camp.gaucho')).toBe(false)
    expect(isStandingsTabEligible(undefined, 'bra.camp.gaucho')).toBe(false)
  })
})

describe('standingsBucket', () => {
  it('maps REGULAR_SEASON and LEAGUE_PHASE without group to LEAGUE', () => {
    expect(standingsBucket({ phase: 'REGULAR_SEASON', group_name: null })).toBe(LEAGUE)
    expect(standingsBucket({ phase: 'LEAGUE_PHASE', group_name: null })).toBe(LEAGUE)
  })

  it('keeps named groups for GROUP_STAGE and prefers group_name on league phases', () => {
    expect(standingsBucket({ phase: 'GROUP_STAGE', group_name: 'A' })).toBe('A')
    expect(standingsBucket({ phase: 'REGULAR_SEASON', group_name: 'A' })).toBe('A')
    expect(standingsBucket({ phase: 'GROUP_STAGE', group_name: null })).toBe(null)
  })

  it('collapses TACA_GUANABARA into GENERAL_RANKING even when group_name is set', () => {
    expect(standingsBucket({ phase: 'TACA_GUANABARA', group_name: null })).toBe(GENERAL_RANKING)
    expect(standingsBucket({ phase: 'TACA_GUANABARA', group_name: 'B' })).toBe(GENERAL_RANKING)
  })

  it('collapses Gaúcho GROUP_STAGE into GENERAL_RANKING by canonical code', () => {
    expect(
      standingsBucket(
        { phase: 'GROUP_STAGE', group_name: null },
        'bra.camp.gaucho',
      ),
    ).toBe(GENERAL_RANKING)
    expect(
      standingsBucket({ phase: 'GROUP_STAGE', group_name: 'A' }, 'bra.camp.gaucho'),
    ).toBe(GENERAL_RANKING)
  })

  it('does not collapse other competitions GROUP_STAGE without named group', () => {
    expect(standingsBucket({ phase: 'GROUP_STAGE', group_name: null }, 'bra.copa_do_brazil')).toBe(
      null,
    )
    expect(standingsBucket({ phase: 'GROUP_STAGE', group_name: 'A' }, 'conmebol.libertadores')).toBe(
      'A',
    )
    expect(standingsBucket({ phase: 'GROUP_STAGE', group_name: null }, null)).toBe(null)
    expect(standingsBucket({ phase: 'GROUP_STAGE', group_name: null }, undefined)).toBe(null)
  })

  it('keeps Gaúcho relegation and knockouts out of general ranking', () => {
    expect(
      standingsBucket(
        { phase: 'RELEGATION_STAGE', group_name: 'Relegation Group' },
        'bra.camp.gaucho',
      ),
    ).toBe('Relegation Group')
    expect(
      standingsBucket({ phase: 'QUARTER_FINALS', group_name: null }, 'bra.camp.gaucho'),
    ).toBe(null)
  })

  it('ignores knockout phases without group_name', () => {
    expect(standingsBucket({ phase: 'QUARTER_FINALS', group_name: null })).toBe(null)
    expect(standingsBucket({ phase: 'TACA_GUANABARA_QUARTER_FINALS', group_name: null })).toBe(null)
    expect(standingsBucket({ phase: 'FINAL', group_name: null })).toBe(null)
  })
})

describe('computeStandings', () => {
  it('awards 3 points to the home winner and 0 to the loser', () => {
    const matches = [
      makeMatch({
        id: 'm1',
        status: 'finished',
        home_score: 2,
        away_score: 1,
      }),
    ]
    const standings = computeStandings(matches)
    const groupA = standings.get('A')!

    const bra = groupA.find((t) => t.team_id === 'bra')!
    const arg = groupA.find((t) => t.team_id === 'arg')!

    expect(bra).toMatchObject({
      p: 3,
      j: 1,
      v: 1,
      e: 0,
      d: 0,
      gf: 2,
      ga: 1,
      sg: 1,
    })
    expect(arg).toMatchObject({
      p: 0,
      j: 1,
      v: 0,
      e: 0,
      d: 1,
      gf: 1,
      ga: 2,
      sg: -1,
    })
  })

  it('awards 1 point to each team on a draw', () => {
    const matches = [
      makeMatch({
        id: 'm1',
        status: 'finished',
        home_score: 1,
        away_score: 1,
      }),
    ]
    const groupA = computeStandings(matches).get('A')!

    for (const t of groupA) {
      expect(t).toMatchObject({ p: 1, j: 1, v: 0, e: 1, d: 0 })
    }
  })

  it('awards 3 points to the away winner', () => {
    const matches = [
      makeMatch({
        id: 'm1',
        status: 'finished',
        home_score: 0,
        away_score: 2,
      }),
    ]
    const groupA = computeStandings(matches).get('A')!
    const bra = groupA.find((t) => t.team_id === 'bra')!
    const arg = groupA.find((t) => t.team_id === 'arg')!

    expect(bra).toMatchObject({ p: 0, d: 1 })
    expect(arg).toMatchObject({ p: 3, v: 1, sg: 2 })
  })

  it('lists teams of an unfinished match with everything zeroed', () => {
    const matches = [makeMatch({ id: 'm1', status: 'scheduled' })]
    const groupA = computeStandings(matches).get('A')!

    expect(groupA).toHaveLength(2)
    for (const t of groupA) {
      expect(t).toMatchObject({ p: 0, j: 0, gf: 0, ga: 0, sg: 0 })
    }
  })

  it('does not count in-progress (not yet finished) matches towards points', () => {
    const matches = [
      makeMatch({
        id: 'm1',
        status: 'scheduled',
        home_score: 1,
        away_score: 0,
      }),
    ]
    const groupA = computeStandings(matches).get('A')!
    for (const t of groupA) {
      expect(t).toMatchObject({ p: 0, j: 0 })
    }
  })

  it('sorts by points, then goal difference, then goals scored', () => {
    const matches = [
      makeMatch({
        id: 'm1',
        group_name: 'B',
        status: 'finished',
        home_team_id: 'x',
        home_team_name: 'X',
        away_team_id: 'y',
        away_team_name: 'Y',
        home_score: 3,
        away_score: 0,
      }),
      makeMatch({
        id: 'm2',
        group_name: 'B',
        status: 'finished',
        home_team_id: 'z',
        home_team_name: 'Z',
        away_team_id: 'y',
        away_team_name: 'Y',
        home_score: 1,
        away_score: 0,
      }),
    ]
    const groupB = computeStandings(matches).get('B')!
    expect(groupB.map((t) => t.team_id)).toEqual(['x', 'z', 'y'])
  })

  it('ignores matches without a group_name', () => {
    const matches = [makeMatch({ id: 'm1', group_name: null })]
    expect(computeStandings(matches).size).toBe(0)
  })

  it('sorts alphabetically by team name if points, goal difference, and goals scored are equal', () => {
    const matches = [
      makeMatch({
        id: 'm1',
        group_name: 'A',
        status: 'finished',
        home_team_id: 't2',
        home_team_name: 'Zeta',
        away_team_id: 't1',
        away_team_name: 'Alfa',
        home_score: 1,
        away_score: 1,
      }),
    ]
    const groupA = computeStandings(matches).get('A')!
    expect(groupA.map((t) => t.team_name)).toEqual(['Alfa', 'Zeta'])
  })

  it('handles multiple groups independently', () => {
    const matches = [
      makeMatch({
        id: 'm1',
        group_name: 'A',
        home_team_name: 'Team A1',
        away_team_name: 'Team A2',
      }),
      makeMatch({
        id: 'm2',
        group_name: 'B',
        home_team_name: 'Team B1',
        away_team_name: 'Team B2',
      }),
    ]
    const standings = computeStandings(matches)
    expect(standings.has('A')).toBe(true)
    expect(standings.has('B')).toBe(true)
    expect(standings.get('A')).toHaveLength(2)
    expect(standings.get('B')).toHaveLength(2)
  })

  it('ignores finished matches with null scores', () => {
    const matches = [
      makeMatch({
        id: 'm1',
        group_name: 'A',
        status: 'finished',
        home_score: null,
        away_score: null,
      }),
    ]
    const groupA = computeStandings(matches).get('A')!
    for (const t of groupA) {
      expect(t).toMatchObject({ p: 0, j: 0, gf: 0, ga: 0, sg: 0 })
    }
  })
})

describe('StandingsTab – render', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  it('shows a loading state', () => {
    vi.spyOn(globalThis, 'fetch').mockReturnValue(new Promise(() => {}))
    render(<StandingsTab competitionId="c1" />)
    expect(screen.getByText(/Carregando/i)).toBeInTheDocument()
  })

  it('shows an error state if fetch fails', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Network failure'))
    render(<StandingsTab competitionId="c1" />)
    await waitFor(() => {
      expect(screen.getByText(/Network failure/i)).toBeInTheDocument()
    })
  })

  it('renders a header for each group', async () => {
    mockFetch([makeMatch({ id: 'm1', group_name: 'A' }), makeMatch({ id: 'm2', group_name: 'B' })])
    render(<StandingsTab competitionId="c1" />)

    await waitFor(() => {
      expect(screen.getByText('Grupo A')).toBeInTheDocument()
      expect(screen.getByText('Grupo B')).toBeInTheDocument()
    })
  })

  it('opens the matches modal when a group header is clicked', async () => {
    mockFetch([
      makeMatch({
        id: 'm1',
        group_name: 'A',
        status: 'finished',
        home_score: 2,
        away_score: 1,
      }),
    ])
    render(<StandingsTab competitionId="c1" />)

    await waitFor(() => {
      expect(screen.getByText('Grupo A')).toBeInTheDocument()
    })

    await userEvent.click(screen.getByRole('button', { name: /Grupo A/i }))

    const dialog = await screen.findByRole('dialog')
    expect(dialog).toBeInTheDocument()
    expect(screen.getByText(/BRA 2 × 1 ARG/i)).toBeInTheDocument()
  })

  it('sorts matches chronologically in the modal', async () => {
    const time1 = new Date(Date.now() - 3_600_000).toISOString()
    const time2 = new Date(Date.now() - 7_200_000).toISOString()
    mockFetch([
      makeMatch({ id: 'm1', group_name: 'A', start_time: time1, status: 'scheduled' }),
      makeMatch({
        id: 'm2',
        group_name: 'A',
        start_time: time2,
        status: 'scheduled',
        home_team_short_name: 'URU',
      }),
    ])
    render(<StandingsTab competitionId="c1" />)

    await waitFor(() => screen.getByText('Grupo A'))
    await userEvent.click(screen.getByRole('button', { name: /Grupo A/i }))

    const dialog = await screen.findByRole('dialog')
    expect(dialog).toBeInTheDocument()

    const matchItems = screen.getAllByRole('listitem')
    expect(matchItems).toHaveLength(2)
    expect(matchItems[0]).toHaveTextContent(/URU/i)
    expect(matchItems[1]).toHaveTextContent(/BRA/i)
  })

  it('renders a finished match with null scores safely in the modal', async () => {
    mockFetch([
      makeMatch({
        id: 'm1',
        group_name: 'A',
        status: 'finished',
        home_score: null,
        away_score: null,
      }),
    ])
    render(<StandingsTab competitionId="c1" />)

    await waitFor(() => screen.getByText('Grupo A'))
    await userEvent.click(screen.getByRole('button', { name: /Grupo A/i }))

    const dialog = await screen.findByRole('dialog')
    expect(dialog).toBeInTheDocument()
    expect(screen.getByText(/BRA – × – ARG/i)).toBeInTheDocument()
  })

  it('shows an empty message when there is no group phase', async () => {
    mockFetch([makeMatch({ id: 'm1', group_name: null })])
    render(<StandingsTab competitionId="c1" />)

    await waitFor(() => {
      expect(screen.getByText(/não tem fase de grupos/i)).toBeInTheDocument()
    })
  })
})

describe('StandingsTab – analytics', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    mockTrackEvent.mockClear()
  })

  it('fires click_standings_ver_grupo with the group when a group header is clicked', async () => {
    mockFetch([makeMatch({ id: 'm1', group_name: 'A' })])
    render(<StandingsTab competitionId="c1" />)

    await waitFor(() => screen.getByText('Grupo A'))
    await userEvent.click(screen.getByRole('button', { name: /Grupo A/i }))

    expect(mockTrackEvent).toHaveBeenCalledWith('click_standings_ver_grupo', {
      group: 'A',
    })
  })
})

describe('StandingsTab — liga (pontos corridos)', () => {
  function leagueMatch(overrides: Partial<Match> = {}): Match {
    return makeMatch({
      group_name: null,
      phase: 'REGULAR_SEASON',
      ...overrides,
    })
  }

  it('renders a single Classificação table from REGULAR_SEASON matches', async () => {
    mockFetch([
      leagueMatch({
        id: 'l1',
        status: 'finished',
        home_score: 2,
        away_score: 0,
      }),
    ])
    render(<StandingsTab competitionId="comp-1" />)
    expect(await screen.findByText('Classificação')).toBeInTheDocument()
    expect(screen.queryByText(/Grupo /)).not.toBeInTheDocument()
    expect(screen.queryByText('ver jogos')).not.toBeInTheDocument()
  })

  it('renders Classificação from LEAGUE_PHASE matches without group_name (Paulista)', async () => {
    mockFetch([
      leagueMatch({
        id: 'p1',
        phase: 'LEAGUE_PHASE',
        status: 'finished',
        home_score: 2,
        away_score: 1,
      }),
      leagueMatch({
        id: 'p2',
        phase: 'LEAGUE_PHASE',
        status: 'finished',
        home_score: 0,
        away_score: 0,
        home_team_id: 'bra',
        away_team_id: 'uru',
        away_team_name: 'Uruguai',
        away_team_short_name: 'URU',
      }),
    ])
    render(<StandingsTab competitionId="paulista" competitionType="cup" />)
    expect(await screen.findByText('Classificação')).toBeInTheDocument()
    expect(screen.queryByText(/Grupo /)).not.toBeInTheDocument()
    expect(screen.queryByText('Ranking geral')).not.toBeInTheDocument()
    const standings = computeStandings([
      leagueMatch({
        id: 'p1',
        phase: 'LEAGUE_PHASE',
        status: 'finished',
        home_score: 2,
        away_score: 1,
      }),
      leagueMatch({
        id: 'p2',
        phase: 'LEAGUE_PHASE',
        status: 'finished',
        home_score: 0,
        away_score: 0,
        home_team_id: 'bra',
        away_team_id: 'uru',
        away_team_name: 'Uruguai',
        away_team_short_name: 'URU',
      }),
    ])
    expect(standings.size).toBe(1)
    expect(standings.has(LEAGUE)).toBe(true)
    const bra = standings.get(LEAGUE)!.find((t) => t.team_id === 'bra')!
    expect(bra.p).toBe(4)
    expect(bra.j).toBe(2)
    expect(bra.v).toBe(1)
    expect(bra.e).toBe(1)
  })

  it('ignores knockout matches (group_name null fora das fases de pontos)', async () => {
    mockFetch([
      leagueMatch({
        id: 'k1',
        phase: 'LAST_16',
        status: 'finished',
        home_score: 1,
        away_score: 0,
      }),
    ])
    render(<StandingsTab competitionId="comp-1" competitionType="cup" />)
    expect(await screen.findByText('Esta competição não tem fase de grupos.')).toBeInTheDocument()
  })

  it('shows a league-appropriate empty state, not the cup message', async () => {
    mockFetch([])
    render(<StandingsTab competitionId="comp-1" competitionType="league" />)
    expect(
      await screen.findByText(
        'Ainda não há jogos das fases de classificação para montar a tabela.',
      ),
    ).toBeInTheDocument()
    expect(screen.queryByText('Esta competição não tem fase de grupos.')).not.toBeInTheDocument()
  })

  it('uses wins as the 2nd tiebreaker (CBF), before goal difference', () => {
    const mk = (
      id: string,
      h: [string, string],
      a: [string, string],
      homeScore: number,
      awayScore: number,
    ) =>
      leagueMatch({
        id,
        status: 'finished',
        home_score: homeScore,
        away_score: awayScore,
        home_team_id: h[0],
        home_team_name: h[1],
        home_team_short_name: h[1].slice(0, 3).toUpperCase(),
        away_team_id: a[0],
        away_team_name: a[1],
        away_team_short_name: a[1].slice(0, 3).toUpperCase(),
      })
    const matches = [
      mk('1', ['aaa', 'Alfa'], ['ccc', 'Gama'], 1, 0),
      mk('2', ['aaa', 'Alfa'], ['ddd', 'Delta'], 0, 5),
      mk('3', ['bbb', 'Beta'], ['ccc', 'Gama'], 0, 0),
      mk('4', ['bbb', 'Beta'], ['ddd', 'Delta'], 0, 0),
      mk('5', ['eee', 'Eco'], ['bbb', 'Beta'], 0, 0),
    ]
    const standings = computeStandings(matches)
    const league = standings.get(LEAGUE)!
    const alfa = league.findIndex((t) => t.team_id === 'aaa')
    const beta = league.findIndex((t) => t.team_id === 'bbb')
    expect(league[alfa].p).toBe(3)
    expect(league[beta].p).toBe(3)
    expect(alfa).toBeLessThan(beta)
  })
})

describe('StandingsTab — forma recente (Últimas 4)', () => {
  const day = (n: number) => new Date(2026, 0, n).toISOString()

  function finished(
    id: string,
    n: number,
    hs: number,
    as_: number,
    overrides: Partial<Match> = {},
  ): Match {
    return makeMatch({
      id,
      status: 'finished',
      home_score: hs,
      away_score: as_,
      group_name: null,
      phase: 'REGULAR_SEASON',
      start_time: day(n),
      ...overrides,
    })
  }

  it('keeps only the last FORM_SIZE results, most recent last, in chronological order', () => {
    const matches = [
      finished('f1', 1, 2, 0),
      finished('f2', 2, 1, 0),
      finished('f3', 3, 1, 1),
      finished('f4', 4, 0, 3),
      finished('f5', 5, 4, 2),
    ].reverse()
    const bra = computeStandings(matches)
      .get(LEAGUE)!
      .find((t) => t.team_id === 'bra')!
    expect(bra.form).toHaveLength(FORM_SIZE)
    expect(bra.form.map((f) => f.result)).toEqual(['v', 'e', 'd', 'v'])
  })

  it('mirrors the result for the away team and labels with score and opponent', () => {
    const arg = computeStandings([finished('f1', 1, 2, 0)])
      .get(LEAGUE)!
      .find((t) => t.team_id === 'arg')!
    expect(arg.form).toEqual([{ result: 'd', label: 'Derrota 2x0 contra BRA' }])
  })

  it('renders one accessible badge per recent match', async () => {
    mockFetch([finished('f1', 1, 2, 0), finished('f2', 2, 1, 1)])
    render(<StandingsTab competitionId="comp-1" competitionType="league" />)
    await screen.findByText('Classificação')
    expect(screen.getByRole('img', { name: 'Vitória 2x0 contra ARG' })).toBeInTheDocument()
    expect(screen.getAllByRole('img', { name: /Empate 1x1/ })).toHaveLength(2)
  })
})

describe('StandingsTab — Taça Guanabara (ranking geral)', () => {
  function tgMatch(overrides: Partial<Match> = {}): Match {
    return makeMatch({
      phase: 'TACA_GUANABARA',
      round: 'TACA_GUANABARA',
      round_label: 'Taça Guanabara',
      group_name: null,
      status: 'finished',
      ...overrides,
    })
  }

  it('merges null and Group B into one GENERAL_RANKING table with correct points', () => {
    const matches = [
      tgMatch({
        id: 'tg-null',
        group_name: null,
        home_score: 2,
        away_score: 0,
      }),
      tgMatch({
        id: 'tg-b',
        group_name: 'B',
        home_score: 1,
        away_score: 1,
        home_team_id: 'fla',
        home_team_name: 'Flamengo',
        home_team_short_name: 'FLA',
        away_team_id: 'vas',
        away_team_name: 'Vasco',
        away_team_short_name: 'VAS',
      }),
    ]
    const standings = computeStandings(matches)
    expect([...standings.keys()]).toEqual([GENERAL_RANKING])
    expect(standings.has('B')).toBe(false)
    expect(standings.has(LEAGUE)).toBe(false)
    const table = standings.get(GENERAL_RANKING)!
    expect(table).toHaveLength(4)
    const bra = table.find((t) => t.team_id === 'bra')!
    const fla = table.find((t) => t.team_id === 'fla')!
    expect(bra.p).toBe(3)
    expect(bra.j).toBe(1)
    expect(fla.p).toBe(1)
    expect(fla.j).toBe(1)
  })

  it('does not mix knockout TG phases into the ranking and does not duplicate teams', () => {
    const matches = [
      tgMatch({ id: 'tg1', home_score: 1, away_score: 0 }),
      tgMatch({
        id: 'tg2',
        group_name: 'B',
        home_score: 0,
        away_score: 2,
      }),
      makeMatch({
        id: 'tg-qf',
        phase: 'TACA_GUANABARA_QUARTER_FINALS',
        round: 'TACA_GUANABARA_QUARTER_FINALS',
        round_label: 'Quartas da Taça Guanabara',
        group_name: null,
        status: 'finished',
        home_score: 3,
        away_score: 0,
        home_team_id: 'flu',
        home_team_name: 'Fluminense',
        home_team_short_name: 'FLU',
        away_team_id: 'bot',
        away_team_name: 'Botafogo',
        away_team_short_name: 'BOT',
      }),
    ]
    const standings = computeStandings(matches)
    expect(standings.size).toBe(1)
    const table = standings.get(GENERAL_RANKING)!
    expect(table.map((t) => t.team_id).sort()).toEqual(['arg', 'bra'])
    const bra = table.find((t) => t.team_id === 'bra')!
    expect(bra.j).toBe(2)
    expect(bra.p).toBe(3)
    expect(table.find((t) => t.team_id === 'flu')).toBeUndefined()
  })

  it('renders Ranking geral with incompleteness note and never Grupo B', async () => {
    mockFetch([
      tgMatch({ id: 'tg-null', home_score: 2, away_score: 0 }),
      tgMatch({
        id: 'tg-b',
        group_name: 'B',
        home_score: 0,
        away_score: 1,
        home_team_id: 'fla',
        home_team_name: 'Flamengo',
        home_team_short_name: 'FLA',
        away_team_id: 'vas',
        away_team_name: 'Vasco',
        away_team_short_name: 'VAS',
      }),
    ])
    render(<StandingsTab competitionId="carioca" competitionType="cup" />)
    expect(await screen.findByText('Ranking geral')).toBeInTheDocument()
    const note = screen.getByRole('note')
    expect(note).toHaveTextContent(/não entrega grupos completos/i)
    expect(note).toHaveTextContent(/não é a classificação oficial dos grupos/i)
    expect(screen.queryByText(/Grupo B/)).not.toBeInTheDocument()
    expect(screen.queryByText('Classificação')).not.toBeInTheDocument()
    expect(screen.queryByText('ver jogos')).not.toBeInTheDocument()
    expect(screen.getByText('Brasil')).toBeInTheDocument()
    expect(screen.getByText('Flamengo')).toBeInTheDocument()
  })

  it('keeps GROUP_STAGE A/B tables separate from TACA_GUANABARA ranking', () => {
    const matches = [
      makeMatch({
        id: 'gs-a',
        phase: 'GROUP_STAGE',
        group_name: 'A',
        status: 'finished',
        home_score: 1,
        away_score: 0,
      }),
      tgMatch({ id: 'tg1', group_name: 'B', home_score: 2, away_score: 2 }),
    ]
    const standings = computeStandings(matches)
    expect(standings.has('A')).toBe(true)
    expect(standings.has(GENERAL_RANKING)).toBe(true)
    expect(standings.has('B')).toBe(false)
    expect(standings.get('A')).toHaveLength(2)
    expect(standings.get(GENERAL_RANKING)).toHaveLength(2)
  })
})

describe('StandingsTab — Gaúcho classificatória (ranking geral)', () => {
  const GAUCHO = 'bra.camp.gaucho'

  function gsMatch(overrides: Partial<Match> = {}): Match {
    return makeMatch({
      phase: 'GROUP_STAGE',
      round: 'GROUP_STAGE',
      round_label: 'Fase de grupos',
      group_name: null,
      status: 'finished',
      ...overrides,
    })
  }

  it('reproduces the missing null-group gap without competition code', () => {
    const matches = [
      gsMatch({ id: 'g-null', home_score: 2, away_score: 0 }),
      gsMatch({
        id: 'g-a',
        group_name: 'A',
        home_score: 1,
        away_score: 1,
        home_team_id: 'gre',
        home_team_name: 'Grêmio',
        home_team_short_name: 'GRE',
        away_team_id: 'int',
        away_team_name: 'Internacional',
        away_team_short_name: 'INT',
      }),
    ]
    const withoutCode = computeStandings(matches)
    expect(withoutCode.has(GENERAL_RANKING)).toBe(false)
    expect(withoutCode.has('A')).toBe(true)
    expect([...withoutCode.keys()]).toEqual(['A'])
  })

  it('merges null and named Gaúcho GROUP_STAGE into one GENERAL_RANKING ordered by points', () => {
    const matches = [
      gsMatch({ id: 'g-null', home_score: 2, away_score: 0 }),
      gsMatch({
        id: 'g-a',
        group_name: 'A',
        home_score: 1,
        away_score: 1,
        home_team_id: 'gre',
        home_team_name: 'Grêmio',
        home_team_short_name: 'GRE',
        away_team_id: 'int',
        away_team_name: 'Internacional',
        away_team_short_name: 'INT',
      }),
    ]
    const standings = computeStandings(matches, GAUCHO)
    expect([...standings.keys()]).toEqual([GENERAL_RANKING])
    expect(standings.has('A')).toBe(false)
    const table = standings.get(GENERAL_RANKING)!
    expect(table).toHaveLength(4)
    expect(table[0].team_id).toBe('bra')
    expect(table[0].p).toBe(3)
    expect(table[0].j).toBe(1)
    const gre = table.find((t) => t.team_id === 'gre')!
    expect(gre.p).toBe(1)
    expect(gre.j).toBe(1)
  })

  it('keeps named GROUP_STAGE of another cup separate and does not collapse globally', () => {
    const matches = [
      gsMatch({
        id: 'copa-a',
        group_name: 'A',
        home_score: 3,
        away_score: 0,
      }),
      gsMatch({
        id: 'copa-b',
        group_name: 'B',
        home_score: 1,
        away_score: 1,
        home_team_id: 'fla',
        home_team_name: 'Flamengo',
        home_team_short_name: 'FLA',
        away_team_id: 'vas',
        away_team_name: 'Vasco',
        away_team_short_name: 'VAS',
      }),
    ]
    const standings = computeStandings(matches, 'conmebol.libertadores')
    expect(standings.has(GENERAL_RANKING)).toBe(false)
    expect(standings.has('A')).toBe(true)
    expect(standings.has('B')).toBe(true)
  })

  it('keeps Gaúcho relegation separate and knockouts out of ranking', () => {
    const matches = [
      gsMatch({ id: 'gs1', home_score: 1, away_score: 0 }),
      makeMatch({
        id: 'rel',
        phase: 'RELEGATION_STAGE',
        round: 'RELEGATION_STAGE',
        round_label: 'Rebaixamento',
        group_name: 'Relegation Group',
        status: 'finished',
        home_score: 2,
        away_score: 2,
        home_team_id: 'aim',
        home_team_name: 'Aimoré',
        home_team_short_name: 'AIM',
        away_team_id: 'sao',
        away_team_name: 'São Luiz',
        away_team_short_name: 'SAO',
      }),
      makeMatch({
        id: 'qf',
        phase: 'QUARTER_FINALS',
        round: 'QUARTER_FINALS',
        round_label: 'Quartas',
        group_name: null,
        status: 'finished',
        home_score: 3,
        away_score: 0,
        home_team_id: 'ypir',
        home_team_name: 'Ypiranga',
        home_team_short_name: 'YPI',
        away_team_id: 'cax',
        away_team_name: 'Caxias',
        away_team_short_name: 'CAX',
      }),
    ]
    const standings = computeStandings(matches, GAUCHO)
    expect(standings.has(GENERAL_RANKING)).toBe(true)
    expect(standings.has('Relegation Group')).toBe(true)
    expect(standings.get(GENERAL_RANKING)!.map((t) => t.team_id).sort()).toEqual(['arg', 'bra'])
    expect(standings.get('Relegation Group')!.map((t) => t.team_id).sort()).toEqual([
      'aim',
      'sao',
    ])
    expect(standings.get(GENERAL_RANKING)!.find((t) => t.team_id === 'ypir')).toBeUndefined()
  })

  it('renders Ranking geral with incompleteness note when competitionCode is Gaúcho', async () => {
    mockFetch([
      gsMatch({ id: 'g-null', home_score: 2, away_score: 0 }),
      gsMatch({
        id: 'g-a',
        group_name: 'A',
        home_score: 0,
        away_score: 1,
        home_team_id: 'gre',
        home_team_name: 'Grêmio',
        home_team_short_name: 'GRE',
        away_team_id: 'int',
        away_team_name: 'Internacional',
        away_team_short_name: 'INT',
      }),
    ])
    render(
      <StandingsTab
        competitionId="gaucho"
        competitionType="cup"
        competitionCode="bra.camp.gaucho"
      />,
    )
    expect(await screen.findByText('Ranking geral')).toBeInTheDocument()
    const note = screen.getByRole('note')
    expect(note).toHaveTextContent(/não entrega grupos completos/i)
    expect(note).toHaveTextContent(/não é a classificação oficial dos grupos/i)
    expect(screen.queryByText(/Grupo A/)).not.toBeInTheDocument()
    expect(screen.getByText('Brasil')).toBeInTheDocument()
    expect(screen.getByText('Internacional')).toBeInTheDocument()
  })

  it('does not enable the Gaúcho exception when competitionCode is missing', async () => {
    mockFetch([gsMatch({ id: 'g-null', home_score: 1, away_score: 0 })])
    render(<StandingsTab competitionId="gaucho" competitionType="cup" />)
    expect(
      await screen.findByText('Esta competição não tem fase de grupos.'),
    ).toBeInTheDocument()
    expect(screen.queryByText('Ranking geral')).not.toBeInTheDocument()
  })
})

describe('StandingsTab — empty state for eligible regional cups', () => {
  const EMPTY_CLASSIFICATION =
    'Ainda não há jogos das fases de classificação para montar a tabela.'
  const NO_GROUPS = 'Esta competição não tem fase de grupos.'

  beforeEach(() => {
    vi.restoreAllMocks()
  })

  it.each([
    ['bra.camp.gaucho', 'gaucho'],
    ['bra.camp.carioca', 'carioca'],
    ['bra.camp.paulista', 'paulista'],
  ] as const)(
    'shows classification empty state for %s without matches',
    async (code, competitionId) => {
      mockFetch([])
      render(
        <StandingsTab
          competitionId={competitionId}
          competitionType="cup"
          competitionCode={code}
        />,
      )
      expect(await screen.findByText(EMPTY_CLASSIFICATION)).toBeInTheDocument()
      expect(screen.queryByText(NO_GROUPS)).not.toBeInTheDocument()
    },
  )

  it('shows classification empty state when Gaúcho has only knockout matches', async () => {
    mockFetch([
      makeMatch({
        id: 'ko1',
        group_name: null,
        phase: 'QUARTER_FINALS',
        status: 'finished',
        home_score: 1,
        away_score: 0,
      }),
    ])
    render(
      <StandingsTab
        competitionId="gaucho"
        competitionType="cup"
        competitionCode="bra.camp.gaucho"
      />,
    )
    expect(await screen.findByText(EMPTY_CLASSIFICATION)).toBeInTheDocument()
    expect(screen.queryByText(NO_GROUPS)).not.toBeInTheDocument()
  })

  it('keeps the groups message for a common cup without standings eligibility', async () => {
    mockFetch([])
    render(
      <StandingsTab
        competitionId="cdb"
        competitionType="cup"
        competitionCode="bra.copa_do_brazil"
      />,
    )
    expect(await screen.findByText(NO_GROUPS)).toBeInTheDocument()
    expect(screen.queryByText(EMPTY_CLASSIFICATION)).not.toBeInTheDocument()
  })

  it('keeps the groups message for a cup without competitionCode', async () => {
    mockFetch([])
    render(<StandingsTab competitionId="cup-no-code" competitionType="cup" />)
    expect(await screen.findByText(NO_GROUPS)).toBeInTheDocument()
    expect(screen.queryByText(EMPTY_CLASSIFICATION)).not.toBeInTheDocument()
  })
})

describe('StandingsTab — tabela com meus palpites', () => {
  afterEach(() => vi.unstubAllGlobals())

  beforeEach(() => {
    vi.restoreAllMocks()
    mockTrackEvent.mockClear()
  })

  function leagueMatch(
    id: string,
    home: [string, string],
    away: [string, string],
    score: [number, number] | null,
    status: Match['status'] = score ? 'finished' : 'scheduled',
  ): Match {
    return makeMatch({
      id,
      phase: 'REGULAR_SEASON',
      group_name: null,
      status,
      home_score: score?.[0] ?? null,
      away_score: score?.[1] ?? null,
      start_time: status === 'finished' ? '2026-11-01T19:00:00Z' : '2026-12-07T19:00:00Z',
      home_team_id: home[0],
      home_team_name: home[1],
      home_team_short_name: home[0].toUpperCase(),
      away_team_id: away[0],
      away_team_name: away[1],
      away_team_short_name: away[0].toUpperCase(),
    })
  }

  function requestUrl(input: string | URL | Request): string {
    if (typeof input === 'string') return input
    return input instanceof URL ? input.toString() : input.url
  }

  function mockFetchWithPicks(
    matches: Match[],
    predictions: Array<{
      match_id: string
      user_id: string
      predicted_home_score: number
      predicted_away_score: number
    }>,
  ) {
    return vi.spyOn(globalThis, 'fetch').mockImplementation((url) => {
      const u = requestUrl(url)
      if (u.includes('/predictions/group')) {
        return Promise.resolve({
          ok: true,
          json: async () => ({
            self_user_id: 'eu',
            members: [],
            predictions,
          }),
        } as Response)
      }
      if (u.includes('/predictions?')) {
        return Promise.resolve({
          ok: true,
          json: async () => ({
            predictions: predictions
              .filter((p) => p.user_id === 'eu')
              .map(({ user_id: _u, ...p }) => p),
          }),
        } as Response)
      }
      return Promise.resolve({
        ok: true,
        json: async () => ({ matches }),
      } as Response)
    })
  }

  it('busca palpites só ao escolher "Meus palpites", filtra por self_user_id, mostra faixa Simulação, cobertura, ± acessível e volta para "Atual"', async () => {
    const user = userEvent.setup()
    const matches = [
      leagueMatch('m1', ['pal', 'Palmeiras'], ['fla', 'Flamengo'], [1, 0]),
      leagueMatch('m2', ['pal', 'Palmeiras'], ['fla', 'Flamengo'], null),
      leagueMatch('m3', ['fla', 'Flamengo'], ['pal', 'Palmeiras'], null),
    ]
    const fetchSpy = mockFetchWithPicks(matches, [
      { match_id: 'm2', user_id: 'eu', predicted_home_score: 0, predicted_away_score: 3 },
      { match_id: 'm2', user_id: 'outro', predicted_home_score: 5, predicted_away_score: 0 },
      { match_id: 'm3', user_id: 'outro', predicted_home_score: 0, predicted_away_score: 4 },
    ])
    const onOpenPredictions = vi.fn((e: React.MouseEvent<HTMLAnchorElement>) => e.preventDefault())

    render(
      <StandingsTab
        competitionId="bra"
        groupId="g1"
        competitionType="league"
        competitionCode="BSA"
        predictionsHref="/grupos/g1"
        onOpenPredictions={onOpenPredictions}
      />,
    )

    await screen.findByText('Palmeiras')
    expect(fetchSpy.mock.calls.some(([url]) => requestUrl(url).includes('/predictions'))).toBe(
      false,
    )

    const initialRows = screen.getAllByRole('row').slice(1)
    expect(initialRows[0]).toHaveTextContent('Palmeiras')
    expect(initialRows[1]).toHaveTextContent('Flamengo')
    expect(initialRows[0]).toHaveTextContent('Título')
    expect(initialRows[1]).toHaveTextContent('G6')
    expect(screen.getByRole('list', { name: 'Zonas da classificação' })).toHaveTextContent(
      /Título.*G6.*Z4/,
    )

    await user.click(screen.getByRole('button', { name: 'Meus palpites' }))

    expect(mockTrackEvent).toHaveBeenCalledWith('click_standings_simular', {
      mode: 'meus_palpites',
    })
    expect(await screen.findByText('Simulação')).toBeInTheDocument()
    expect(fetchSpy.mock.calls.some(([url]) => requestUrl(url).includes('/predictions?'))).toBe(
      true,
    )
    expect(
      fetchSpy.mock.calls.some(([url]) => requestUrl(url).includes('/predictions/group')),
    ).toBe(false)
    expect(
      screen.getByText(
        'Tabela se 1 jogo terminar como você palpitou. 1 jogo sem palpite fica de fora.',
      ),
    ).toBeInTheDocument()

    const simRows = screen.getAllByRole('row').slice(1)
    expect(simRows[0]).toHaveTextContent('Flamengo')
    expect(simRows[0]).toHaveTextContent('sobe 1 posição')
    expect(simRows[1]).toHaveTextContent('Palmeiras')
    expect(simRows[1]).toHaveTextContent('cai 1 posição')
    expect(simRows[0]).toHaveTextContent('Título')
    expect(simRows[1]).toHaveTextContent('G6')
    expect(screen.getByRole('list', { name: 'Zonas da classificação' })).toBeVisible()

    const shortcut = screen.getByRole('link', { name: 'Palpitar' })
    expect(shortcut).toHaveAttribute('href', '/grupos/g1')
    await user.click(shortcut)
    expect(onOpenPredictions).toHaveBeenCalledTimes(1)

    await user.click(screen.getByRole('button', { name: 'Atual' }))
    expect(mockTrackEvent).toHaveBeenCalledWith('click_standings_simular', { mode: 'atual' })
    expect(screen.queryByText('Simulação')).not.toBeInTheDocument()
    const restoredRows = screen.getAllByRole('row').slice(1)
    expect(restoredRows[0]).toHaveTextContent('Palmeiras')
    expect(restoredRows[1]).toHaveTextContent('Flamengo')
  })

  it('edita o rascunho, calcula a diferença para Atual e prioriza um resultado novo', async () => {
    const user = userEvent.setup()
    vi.stubGlobal('matchMedia', () => ({ matches: true }))
    const open = leagueMatch('open', ['fla', 'Flamengo'], ['pal', 'Palmeiras'], null)
    const next = {
      ...leagueMatch('next', ['pal', 'Palmeiras'], ['fla', 'Flamengo'], null),
      round: '2',
      round_label: 'Rodada 2',
    }
    const live = leagueMatch('live', ['bot', 'Botafogo'], ['flu', 'Fluminense'], [1, 0], 'live')
    const matches = [open, live, next]
    mockFetchWithPicks(matches, [])
    const { queryClient } = render(
      <StandingsTab
        competitionId="draft"
        groupId="g-draft"
        userId="eu"
        competitionType="league"
        competitionCode="BSA"
      />,
    )

    await user.click(await screen.findByRole('button', { name: 'Simular' }))
    const panel = within(await screen.findByRole('region', { name: 'Placares da rodada' }))
    const goBack = panel.getByRole('button', { name: 'Rodada anterior' })
    const goNext = panel.getByRole('button', { name: 'Próxima rodada' })
    expect(goBack).toBeEnabled()
    expect(goNext).toBeDisabled()
    await user.click(goBack)
    const low = panel.getByRole('button', { name: 'Menos um gol do Botafogo' })
    expect(low).toHaveAttribute('aria-disabled', 'true')
    await user.click(low)
    const liveGame = panel.getByRole('listitem', { name: 'Botafogo × Fluminense' })
    expect(liveGame).toHaveTextContent('Ao vivo')
    expect(liveGame).toHaveTextContent('1x0')
    const home = panel.getByRole('button', { name: 'Mais um gol do Flamengo' })
    const away = panel.getByRole('button', { name: 'Mais um gol do Palmeiras' })
    const game = panel.getByRole('listitem', { name: 'Flamengo × Palmeiras' })
    const table = within(screen.getByRole('region', { name: 'Tabela simulada' }))
    const awayRow = table.getByRole('row', { name: /Palmeiras/ })
    await user.click(away)
    expect(awayRow).toHaveTextContent('sobe 2 posições')
    expect(awayRow).toHaveAttribute('data-draft-moved')
    expect(panel.getByRole('button', { name: 'Palmeiras sobe 1 posição' })).toBeVisible()
    expect(game).toHaveTextContent('ajustado')
    await user.click(home)
    await user.click(panel.getByRole('button', { name: 'Limpar' }))
    expect(within(game).getAllByText('–')).toHaveLength(2)
    await user.click(panel.getByRole('button', { name: 'Galera' }))
    expect(panel.getByRole('paragraph')).toHaveTextContent(
      'Nenhum jogo preenchido pela Galera.',
    )
    expect(within(game).getAllByText('–')).toHaveLength(2)
    await user.click(panel.getByRole('button', { name: 'Sortear' }))
    expect(panel.getByRole('paragraph')).toHaveTextContent(
      '2 jogos com placar sorteado',
    )
    expect(within(game).queryByText('–')).not.toBeInTheDocument()
    await user.click(panel.getByRole('button', { name: 'Meus palpites' }))
    expect(panel.getByRole('paragraph')).toBeEmptyDOMElement()
    await user.click(home)
    await user.click(panel.getByRole('button', { name: 'Voltar tudo aos meus palpites' }))
    expect(game).not.toHaveTextContent('ajustado')
    await user.click(home)
    await user.click(panel.getByRole('button', { name: 'Ver tabela' }))
    await user.click(panel.getByRole('button', { name: 'Editar placares' }))

    await act(async () => {
      queryClient.setQueryData(['matches', 'draft'], {
        matches: [{ ...open, status: 'finished', home_score: 0, away_score: 3 }, live, next],
        default_round: '1',
      })
    })
    expect(await within(game).findByText('Encerrado')).toBeInTheDocument()
    expect(within(game).queryByRole('button')).not.toBeInTheDocument()
    expect(within(game).getByText('3')).toBeInTheDocument()
    expect(panel.getAllByRole('listitem').at(-1)).toBe(game)
  })

  it('mantém a classificação atual enquanto carrega os palpites da simulação', async () => {
    const user = userEvent.setup()
    const matches = [
      leagueMatch('m1', ['pal', 'Palmeiras'], ['fla', 'Flamengo'], [1, 0]),
      leagueMatch('m2', ['pal', 'Palmeiras'], ['fla', 'Flamengo'], null),
    ]
    vi.spyOn(globalThis, 'fetch').mockImplementation((url) => {
      if (requestUrl(url).includes('/predictions?')) return new Promise(() => {})
      return Promise.resolve({ ok: true, json: async () => ({ matches }) } as Response)
    })

    render(
      <StandingsTab
        competitionId="bra"
        groupId="g1"
        competitionType="league"
        competitionCode="bra.1"
      />,
    )

    await screen.findByText('Palmeiras')
    await user.click(screen.getByRole('button', { name: 'Meus palpites' }))

    expect(screen.getByText('Carregando seus palpites...')).toBeInTheDocument()
    expect(screen.getByRole('status').textContent).toMatch(/Atual/)
    expect(screen.getByRole('table')).toBeInTheDocument()
  })

  it('mostra estado vazio com atalho para Palpitar quando a pessoa não tem palpites nos jogos que faltam', async () => {
    const user = userEvent.setup()
    const matches = [
      leagueMatch('m1', ['pal', 'Palmeiras'], ['fla', 'Flamengo'], [1, 0]),
      leagueMatch('m2', ['pal', 'Palmeiras'], ['fla', 'Flamengo'], null),
    ]
    mockFetchWithPicks(matches, [
      { match_id: 'm2', user_id: 'outro', predicted_home_score: 2, predicted_away_score: 0 },
    ])
    const onOpenPredictions = vi.fn((e: React.MouseEvent<HTMLAnchorElement>) => e.preventDefault())

    render(
      <StandingsTab
        competitionId="bra"
        groupId="g1"
        competitionType="league"
        competitionCode="bra.1"
        predictionsHref="/grupos/g1"
        onOpenPredictions={onOpenPredictions}
      />,
    )

    await screen.findByText('Palmeiras')
    await user.click(screen.getByRole('button', { name: 'Meus palpites' }))

    expect(
      await screen.findByText(
        'Você ainda não palpitou nos jogos que faltam. Faça seus palpites para ver como a tabela ficaria.',
      ),
    ).toBeInTheDocument()
    expect(screen.queryByRole('table')).not.toBeInTheDocument()

    const link = screen.getByRole('link', { name: 'Ir para Palpitar' })
    expect(link).toHaveAttribute('href', '/grupos/g1')
    await user.click(link)
    expect(onOpenPredictions).toHaveBeenCalledTimes(1)
  })

  it('oculta o controle quando todos os jogos da tabela já terminaram', async () => {
    const matches = [leagueMatch('m1', ['pal', 'Palmeiras'], ['fla', 'Flamengo'], [1, 0])]
    mockFetchWithPicks(matches, [])

    render(
      <StandingsTab
        competitionId="bra"
        groupId="g1"
        competitionType="league"
        competitionCode="bra.1"
      />,
    )

    await screen.findByText('Palmeiras')
    expect(screen.queryByRole('button', { name: 'Meus palpites' })).not.toBeInTheDocument()
  })

  it('funciona por grupo em copa com fase de grupos em aberto e oculta quando só restam jogos de mata-mata', async () => {
    const user = userEvent.setup()
    const openGroupMatches = [
      makeMatch({
        id: 'g1',
        group_name: 'A',
        phase: 'GROUP_STAGE',
        status: 'finished',
        home_score: 1,
        away_score: 0,
        home_team_id: 'bra',
        home_team_name: 'Brasil',
        away_team_id: 'arg',
        away_team_name: 'Argentina',
      }),
      makeMatch({
        id: 'g2',
        group_name: 'A',
        phase: 'GROUP_STAGE',
        status: 'scheduled',
        home_score: null,
        away_score: null,
        home_team_id: 'arg',
        home_team_name: 'Argentina',
        away_team_id: 'bra',
        away_team_name: 'Brasil',
      }),
    ]
    const fetchSpy = mockFetchWithPicks(openGroupMatches, [
      { match_id: 'g2', user_id: 'eu', predicted_home_score: 3, predicted_away_score: 0 },
    ])

    const { unmount } = render(
      <StandingsTab
        competitionId="lib"
        groupId="group-cup"
        competitionType="cup"
        competitionCode="conmebol.libertadores"
      />,
    )

    await screen.findByText('Grupo A')
    await user.click(screen.getByRole('button', { name: 'Meus palpites' }))
    expect(await screen.findByText('Simulação')).toBeInTheDocument()
    expect(fetchSpy.mock.calls.some(([url]) => requestUrl(url).includes('/predictions?'))).toBe(
      true,
    )
    expect(
      fetchSpy.mock.calls.some(([url]) => requestUrl(url).includes('/predictions/group')),
    ).toBe(false)
    const rows = screen.getAllByRole('row').slice(1)
    expect(rows[0]).toHaveTextContent('Argentina')
    unmount()

    const finishedGroupMatches = [
      makeMatch({
        id: 'g1',
        group_name: 'A',
        phase: 'GROUP_STAGE',
        status: 'finished',
        home_score: 1,
        away_score: 0,
      }),
      makeMatch({
        id: 'ko1',
        group_name: null,
        phase: 'QUARTER_FINALS',
        status: 'scheduled',
        home_score: null,
        away_score: null,
      }),
    ]
    mockFetchWithPicks(finishedGroupMatches, [])
    render(
      <StandingsTab
        competitionId="lib-done"
        groupId="group-cup-done"
        competitionType="cup"
        competitionCode="conmebol.libertadores"
      />,
    )
    await screen.findByText('Grupo A')
    expect(screen.queryByRole('button', { name: 'Meus palpites' })).not.toBeInTheDocument()
  })

  it.each([
    { cache: 'vazio', oldGroupData: false },
    { cache: 'invalidado', oldGroupData: true },
  ])('edita a partir dos meus palpites com cache do grupo $cache durante a busca e após falha', async ({ oldGroupData }) => {
    const groupId = oldGroupData ? 'g-draft-invalidated' : 'g-draft-recovery'
    const user = userEvent.setup()
    vi.stubGlobal('matchMedia', () => ({ matches: true }))
    const matches = [leagueMatch('m1', ['pal', 'Palmeiras'], ['fla', 'Flamengo'], null)]
    const prediction = {
      user_id: 'u1',
      match_id: 'm1',
      predicted_home_score: 3,
      predicted_away_score: 2,
    }
    let respondWithGroup = (_response: Response) => {}
    const groupResponse = new Promise<Response>((resolve) => {
      respondWithGroup = resolve
    })
    const groupFetch = vi.fn<() => Promise<Response>>()
      .mockReturnValueOnce(groupResponse)
      .mockResolvedValue({
        ok: true,
        json: async () => ({ self_user_id: 'u1', members: [], predictions: [prediction] }),
      } as Response)
    vi.spyOn(globalThis, 'fetch').mockImplementation((url) => {
      const path = requestUrl(url)
      if (path.includes('/predictions/group')) return groupFetch()
      const data = path.includes('/predictions?') ? { predictions: [prediction] } : { matches }
      return Promise.resolve({ ok: true, json: async () => data } as Response)
    })

    const { queryClient } = render(
      <StandingsTab
        competitionId="bra"
        groupId={groupId}
        userId="u1"
        competitionType="league"
        competitionCode="BSA"
      />,
    )

    if (oldGroupData) {
      await act(async () => {
        queryClient.setQueryData(groupPredictionsQueryKey(groupId), {
          self_user_id: 'u1',
          members: [],
          predictions: [{ ...prediction, predicted_home_score: 1 }],
        }, { updatedAt: Date.now() - 1000 })
        await invalidateGroupPredictions(queryClient)
      })
    }
    await user.click(await screen.findByRole('button', { name: 'Meus palpites' }))
    await screen.findByText('Simulação')
    await user.click(screen.getByRole('button', { name: 'Simular' }))
    const panel = within(screen.getByRole('region', { name: 'Placares da rodada' }))
    const crowd = panel.getByRole('button', { name: 'Galera' })
    expect(crowd).toHaveProperty('disabled', !oldGroupData)
    await user.click(panel.getByRole('button', { name: 'Mais um gol do Palmeiras' }))
    expect(readStandingsDraft(standingsDraftKey('u1', groupId, 'bra')).get('m1')).toEqual({
      home: 4,
      away: 2,
    })

    respondWithGroup({ ok: false, status: 500 } as Response)
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Não deu para carregar os palpites do grupo.',
    )
    expect(crowd).toBeDisabled()
    expect(panel.getByRole('button', { name: 'Mais um gol do Palmeiras' })).toBeEnabled()
    await user.click(screen.getByRole('button', { name: 'Tentar novamente' }))
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument())
    expect(crowd).toBeEnabled()
    expect(groupFetch).toHaveBeenCalledTimes(2)
  })

  it('não mantém o editor aberto após uma falha usando palpites próprios invalidados', async () => {
    const user = userEvent.setup()
    vi.stubGlobal('matchMedia', () => ({ matches: true }))
    const matches = [leagueMatch('m1', ['pal', 'Palmeiras'], ['fla', 'Flamengo'], null)]
    const prediction = { match_id: 'm1', predicted_home_score: 1, predicted_away_score: 2 }
    let ownFails = false
    vi.spyOn(globalThis, 'fetch').mockImplementation((url) => {
      const path = requestUrl(url)
      if (path.includes('/predictions/group') || (ownFails && path.includes('/predictions?'))) {
        return Promise.resolve({ ok: false, status: 500 } as Response)
      }
      const data = path.includes('/predictions?') ? { predictions: [prediction] } : { matches }
      return Promise.resolve({ ok: true, json: async () => data } as Response)
    })
    const { queryClient } = render(
      <StandingsTab
        competitionId="bra"
        groupId="g-invalidated-own"
        userId="u1"
        competitionType="league"
        competitionCode="BSA"
      />,
    )

    await user.click(await screen.findByRole('button', { name: 'Meus palpites' }))
    await screen.findByText('Simulação')
    await user.click(screen.getByRole('button', { name: 'Atual' }))
    await act(async () => {
      await invalidateGroupPredictions(queryClient)
    })
    ownFails = true
    await user.click(screen.getByRole('button', { name: 'Simular' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Não deu para carregar os palpites do grupo.',
    )
    expect(screen.queryByRole('region', { name: 'Placares da rodada' })).not.toBeInTheDocument()
  })

  describe('Simular aberto direto', () => {
    const matches = [leagueMatch('m1', ['pal', 'Palmeiras'], ['fla', 'Flamengo'], null)]
    const pick = (home: number) => ({
      user_id: 'u1',
      match_id: 'm1',
      predicted_home_score: home,
      predicted_away_score: 2,
    })
    const failure = { ok: false, status: 500 } as Response
    const ownResponse = (home: number) =>
      ({ ok: true, json: async () => ({ predictions: [pick(home)] }) }) as Response
    const groupResponse = (home: number) =>
      ({
        ok: true,
        json: async () => ({ self_user_id: 'u1', members: [], predictions: [pick(home)] }),
      }) as Response

    function openStandings(groupId: string, games = matches) {
      vi.stubGlobal('matchMedia', () => ({ matches: true }))
      const requests = { own: [] as ((r: Response) => void)[], group: [] as ((r: Response) => void)[] }
      vi.spyOn(globalThis, 'fetch').mockImplementation((url) => {
        const path = requestUrl(url)
        if (!path.includes('/predictions'))
          return Promise.resolve({ ok: true, json: async () => ({ matches: games }) } as Response)
        const pending = path.includes('/predictions/group') ? requests.group : requests.own
        return new Promise<Response>((resolve) => {
          pending.push(resolve)
        })
      })
      const view = render(
        <StandingsTab
          competitionId="bra"
          groupId={groupId}
          userId="u1"
          competitionType="league"
          competitionCode="BSA"
        />,
      )
      return { ...view, requests }
    }
    const simulate = async (user: ReturnType<typeof userEvent.setup>) =>
      user.click(await screen.findByRole('button', { name: 'Simular' }))
    const editor = () => screen.queryByRole('region', { name: 'Placares da rodada' })
    const settle = (resolve: (r: Response) => void, response: Response) =>
      act(async () => {
        resolve(response)
        await new Promise((done) => {
          setTimeout(done, 5)
        })
      })

    it('só libera a edição com os palpites próprios e mantém o ajuste quando o grupo chega', async () => {
      const user = userEvent.setup()
      const { requests } = openStandings('g-cold')
      await simulate(user)
      expect(editor()).not.toBeInTheDocument()
      expect(screen.getByText('Carregando seus palpites...')).toBeInTheDocument()

      await settle(requests.own[0], ownResponse(3))
      const game = screen.getByRole('listitem', { name: 'Palmeiras × Flamengo' })
      expect(game).toHaveTextContent('seu palpite 3x2')
      const crowd = screen.getByRole('button', { name: 'Galera' })
      expect(crowd).toBeDisabled()
      await user.click(screen.getByRole('button', { name: 'Mais um gol do Palmeiras' }))

      await settle(requests.group[0], groupResponse(3))
      expect(crowd).toBeEnabled()
      expect(game).toHaveTextContent('ajustado')
      expect(readStandingsDraft(standingsDraftKey('u1', 'g-cold', 'bra')).get('m1')).toEqual({
        home: 4,
        away: 2,
      })
      expect([requests.own.length, requests.group.length]).toEqual([1, 1])
    })

    it('usa a resposta do grupo quando a busca dos palpites próprios falha', async () => {
      const user = userEvent.setup()
      const { requests } = openStandings('g-own-failed')
      await simulate(user)
      await settle(requests.own[0], failure)
      expect(editor()).not.toBeInTheDocument()
      expect(screen.queryByRole('alert')).not.toBeInTheDocument()
      await settle(requests.group[0], groupResponse(3))
      expect(editor()).toHaveTextContent('seu palpite 3x2')
      expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    })

    describe.each([
      { cache: 'vazio', oldGroupData: false },
      { cache: 'invalidado', oldGroupData: true },
    ])('repetição com cache do grupo $cache', ({ cache, oldGroupData }) => {
      async function openWithGroupFailure(own: Response) {
        const user = userEvent.setup()
        const groupId = `g-retry-${cache}-${own.ok}`
        const { requests, queryClient } = openStandings(groupId)
        if (oldGroupData) {
          queryClient.setQueryData(groupPredictionsQueryKey(groupId), {
            self_user_id: 'u1',
            members: [],
            predictions: [pick(1)],
          })
          await invalidateGroupPredictions(queryClient)
        }
        await simulate(user)
        await settle(requests.group[0], failure)
        await settle(requests.own[0], own)
        expect(screen.getByRole('alert')).toBeInTheDocument()
        await user.click(screen.getByRole('button', { name: 'Tentar novamente' }))
        return requests
      }

      it('refaz as duas buscas e não repete o alerta enquanto o grupo está em voo', async () => {
        const requests = await openWithGroupFailure(failure)
        expect(editor()).not.toBeInTheDocument()
        await settle(requests.own[1], ownResponse(3))
        expect(editor()).toHaveTextContent('seu palpite 3x2')
        expect(screen.queryByRole('alert')).not.toBeInTheDocument()
        await settle(requests.group[1], groupResponse(3))
        expect(screen.queryByRole('alert')).not.toBeInTheDocument()
        expect(screen.getByRole('button', { name: 'Galera' })).toBeEnabled()
      })

      it('refaz só a busca do grupo e volta a alertar se ela falhar de novo', async () => {
        const requests = await openWithGroupFailure(ownResponse(3))
        expect(editor()).toHaveTextContent('seu palpite 3x2')
        expect(screen.queryByRole('alert')).not.toBeInTheDocument()
        await settle(requests.group[1], failure)
        expect(screen.getByRole('alert')).toBeInTheDocument()
        expect(editor()).toHaveTextContent('seu palpite 3x2')
        expect([requests.own.length, requests.group.length]).toEqual([1, 2])
      })
    })

    it.each([
      { cache: 'anterior ao início do jogo', locked: 0, available: false },
      { cache: 'com palpites travados', locked: 1, available: true },
    ])('Galera durante a atualização de um cache $cache', async ({ locked, available }) => {
      const user = userEvent.setup()
      const groupId = `g-crowd-${locked}`
      const live = leagueMatch('m1', ['pal', 'Palmeiras'], ['fla', 'Flamengo'], [1, 0], 'live')
      const { requests, queryClient } = openStandings(groupId, [live])
      const group = (value: number) => ({
        self_user_id: 'u1',
        members: [],
        predictions: [{ ...pick(3), locked: value }],
      })
      queryClient.setQueryData(groupPredictionsQueryKey(groupId), group(locked), {
        updatedAt: Date.now() - 31_000,
      })
      await simulate(user)
      const crowd = screen.getByRole('button', { name: 'Galera' })
      expect(crowd).toHaveProperty('disabled', !available)

      await settle(requests.group[0], { ok: true, json: async () => group(1) } as Response)
      expect(crowd).toBeEnabled()
      await user.click(crowd)
      expect(screen.getByRole('region', { name: 'Placares da rodada' })).toHaveTextContent(
        '1 jogo com o placar mais palpitado do grupo.',
      )
    })

    it('ignora o cache do grupo que pertence a outra conta', async () => {
      const user = userEvent.setup()
      const { requests, queryClient } = openStandings('g-other-account')
      queryClient.setQueryData(groupPredictionsQueryKey('g-other-account'), {
        self_user_id: 'u2',
        members: [],
        predictions: [{ ...pick(1), user_id: 'u2' }],
      })
      await simulate(user)
      expect(editor()).not.toBeInTheDocument()
      await settle(requests.own[0], ownResponse(3))
      expect(editor()).toHaveTextContent('seu palpite 3x2')
      expect(screen.getByRole('button', { name: 'Galera' })).toBeDisabled()

      await user.click(screen.getByRole('button', { name: 'Tentar novamente' }))
      await settle(requests.group[0], groupResponse(3))
      expect(screen.queryByRole('alert')).not.toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Galera' })).toBeEnabled()
    })

    it('não busca os palpites próprios quando o grupo já está em cache', async () => {
      const user = userEvent.setup()
      const { requests, queryClient } = openStandings('g-warm')
      queryClient.setQueryData(groupPredictionsQueryKey('g-warm'), {
        self_user_id: 'u1',
        members: [],
        predictions: [pick(3)],
      })
      await simulate(user)
      expect(editor()).toHaveTextContent('seu palpite 3x2')
      expect(screen.getByRole('button', { name: 'Galera' })).toBeEnabled()
      expect([requests.own.length, requests.group.length]).toEqual([0, 0])
    })

    it('não mostra palpites invalidados enquanto busca os novos', async () => {
      const user = userEvent.setup()
      const { requests, queryClient } = openStandings('g-invalidated')
      queryClient.setQueryData(groupPredictionsQueryKey('g-invalidated'), {
        self_user_id: 'u1',
        members: [],
        predictions: [pick(1)],
      })
      await invalidateGroupPredictions(queryClient)
      await simulate(user)
      expect(editor()).not.toBeInTheDocument()
      await settle(requests.own[0], ownResponse(3))
      expect(editor()).toHaveTextContent('seu palpite 3x2')
    })
  })

  it('isola cache por usuário, invalida após salvar e refaz busca em erro/troca de grupo', async () => {
    const user = userEvent.setup()
    const matches = [
      leagueMatch('m1', ['pal', 'Palmeiras'], ['fla', 'Flamengo'], [1, 0]),
      leagueMatch('m2', ['pal', 'Palmeiras'], ['fla', 'Flamengo'], null),
    ]
    let remainingFailures = 2
    let awayGoals = 3
    let activeGroup = 'g1'
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation((url) => {
      const u = requestUrl(url)
      if (u.includes('/predictions?')) {
        if (remainingFailures > 0) {
          remainingFailures -= 1
          return Promise.resolve({ ok: false, status: 500, json: async () => ({}) } as Response)
        }
        const group = new URL(u, 'http://localhost').searchParams.get('group_id')
        const score = group === 'g2' ? [4, 0] : [0, awayGoals]
        return Promise.resolve({
          ok: true,
          json: async () => ({
            predictions: [
              { match_id: 'm2', predicted_home_score: score[0], predicted_away_score: score[1] },
            ],
          }),
        } as Response)
      }
      return Promise.resolve({ ok: true, json: async () => ({ matches }) } as Response)
    })

    const { queryClient, rerender } = render(
      <StandingsTab
        competitionId="bra"
        groupId={activeGroup}
        userId="u1"
        competitionType="league"
        competitionCode="BSA"
      />,
    )

    await screen.findByText('Palmeiras')
    await user.click(screen.getByRole('button', { name: 'Meus palpites' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Não deu para carregar seus palpites.',
    )

    await user.click(screen.getByRole('button', { name: 'Atual' }))
    expect(screen.getByRole('table')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Meus palpites' }))
    await user.click(await screen.findByRole('button', { name: 'Tentar novamente' }))
    expect(await screen.findByText('Simulação')).toBeInTheDocument()
    expect(screen.getAllByRole('row').slice(1)[0]).toHaveTextContent('Flamengo')

    awayGoals = 0
    await act(async () => {
      await invalidateGroupPredictions(queryClient)
    })
    await user.click(screen.getByRole('button', { name: 'Atual' }))
    await user.click(screen.getByRole('button', { name: 'Meus palpites' }))
    await waitFor(() => {
      expect(screen.getAllByRole('row').slice(1)[0]).toHaveTextContent('Palmeiras')
    })

    const ownCallsBeforeUserSwitch = fetchSpy.mock.calls.filter(([u]) =>
      requestUrl(u).includes('/predictions?'),
    ).length
    rerender(
      <StandingsTab
        competitionId="bra"
        groupId="g1"
        userId="u2"
        competitionType="league"
        competitionCode="BSA"
      />,
    )
    await waitFor(() => {
      expect(
        fetchSpy.mock.calls.filter(([u]) => requestUrl(u).includes('/predictions?')).length,
      ).toBe(ownCallsBeforeUserSwitch + 1)
    })

    activeGroup = 'g2'
    rerender(
      <StandingsTab
        competitionId="bra"
        groupId={activeGroup}
        userId="u2"
        competitionType="league"
        competitionCode="BSA"
      />,
    )
    await waitFor(() => {
      expect(
        fetchSpy.mock.calls.some(([u]) => requestUrl(u).includes('/predictions?group_id=g2')),
      ).toBe(true)
    })
    expect(fetchSpy.mock.calls.some(([u]) => requestUrl(u).includes('/predictions/group'))).toBe(
      false,
    )
  })

  it('bloqueia Galera após erro de refresh do grupo e restaura com dados frescos ao tentar novamente', async () => {
    const user = userEvent.setup()
    vi.stubGlobal('matchMedia', () => ({ matches: true }))
    const matches = [
      leagueMatch('m1', ['pal', 'Palmeiras'], ['fla', 'Flamengo'], [1, 0], 'live'),
      leagueMatch('m2', ['pal', 'Palmeiras'], ['fla', 'Flamengo'], null),
    ]
    let failGroupRefresh = true
    vi.spyOn(globalThis, 'fetch').mockImplementation((url) => {
      const path = requestUrl(url)
      if (path.includes('/predictions/group')) {
        if (failGroupRefresh) {
          failGroupRefresh = false
          return Promise.resolve({ ok: false, status: 500 } as Response)
        }
        return Promise.resolve({
          ok: true,
          json: async () => ({
            self_user_id: 'eu',
            members: [],
            predictions: [
              {
                match_id: 'm1',
                user_id: 'outro',
                predicted_home_score: 2,
                predicted_away_score: 1,
                locked: 1,
              },
            ],
          }),
        } as Response)
      }
      if (path.includes('/predictions?')) {
        return Promise.resolve({
          ok: true,
          json: async () => ({
            predictions: [{ match_id: 'm2', predicted_home_score: 0, predicted_away_score: 2 }],
          }),
        } as Response)
      }
      return Promise.resolve({ ok: true, json: async () => ({ matches }) } as Response)
    })

    const { queryClient } = render(
      <StandingsTab
        competitionId="bra"
        groupId="g-stale-galera"
        userId="eu"
        competitionType="league"
        competitionCode="BSA"
      />,
    )
    queryClient.setQueryData(groupPredictionsQueryKey('g-stale-galera'), {
      self_user_id: 'eu',
      members: [],
      predictions: [
        {
          match_id: 'm1',
          user_id: 'outro',
          predicted_home_score: 5,
          predicted_away_score: 0,
          locked: 1,
        },
      ],
    })
    await act(async () => {
      await invalidateGroupPredictions(queryClient)
    })

    await user.click(await screen.findByRole('button', { name: 'Meus palpites' }))
    await screen.findByText('Simulação')

    await user.click(screen.getByRole('button', { name: 'Simular' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Não deu para carregar os palpites do grupo.',
    )
    const panel = within(screen.getByRole('region', { name: 'Placares da rodada' }))
    const crowd = panel.getByRole('button', { name: 'Galera' })
    expect(crowd).toBeDisabled()

    await user.click(screen.getByRole('button', { name: 'Tentar novamente' }))
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument())
    expect(crowd).toBeEnabled()
    await user.click(crowd)
    expect(readStandingsDraft(standingsDraftKey('eu', 'g-stale-galera', 'bra')).get('m1')).toEqual({
      home: 2,
      away: 1,
    })
  })
})

describe('simulação recebida', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('abre o editor sem buscar palpites e permite copiar o cenário', async () => {
    const user = userEvent.setup()
    vi.stubGlobal('matchMedia', () => ({ matches: true }))
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValueOnce(new Error())
    mockFetch([makeMatch()])
    vi.mocked(fetch).mockClear()
    render(<StandingsTab competitionId="cup" sharedDraft={readStandingsDraftShare('#s=2.bad')} />)

    expect(await screen.findByRole('region', { name: 'Tabela simulada' })).toBeVisible()
    expect(screen.getByText(/Não deu para ler/)).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Mais um gol do Brasil' }))
    await user.click(screen.getByRole('button', { name: /^Compartilhar$/ }))
    await user.click(screen.getByRole('button', { name: 'Copiar link' }))
    const field = screen.getByRole('textbox', { name: 'Link da simulação' })
    expect(readStandingsDraftShare(new URL((field as HTMLInputElement).value).hash).scores).toEqual(
      new Map([['m1', { home: 1, away: 0 }]]),
    )
    await user.click(screen.getByRole('button', { name: 'Copiar link' }))
    expect(await screen.findByRole('button', { name: 'Link copiado' })).toBeVisible()
    expect(screen.queryByText('Link copiado.', { ignore: '.sr-only' })).not.toBeInTheDocument()
    expect(writeText).toHaveBeenCalledTimes(2)
    expect(mockTrackEvent).toHaveBeenCalledWith('click_standings_compartilhar', { type: 'link' })
    expect(vi.mocked(fetch).mock.calls.every(([url]) => !String(url).includes('predictions'))).toBe(
      true,
    )
  })

  it('confirma o link no botão por 2 s e renova a confirmação no segundo toque', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
      vi.stubGlobal('matchMedia', () => ({ matches: true }))
      mockFetch([makeMatch()])
      render(<StandingsTab competitionId="cup" sharedDraft={readStandingsDraftShare('#s=2.bad')} />)
      await screen.findByRole('region', { name: 'Tabela simulada' })
      await user.click(screen.getByRole('button', { name: /^Compartilhar$/ }))
      await user.click(screen.getByRole('button', { name: 'Copiar link' }))
      expect(await screen.findByRole('button', { name: 'Link copiado' })).toBeVisible()

      await act(() => vi.advanceTimersByTimeAsync(1500))
      await user.click(screen.getByRole('button', { name: 'Link copiado' }))
      await act(() => vi.advanceTimersByTimeAsync(1500))
      expect(screen.getByRole('button', { name: 'Link copiado' })).toBeVisible()

      await act(() => vi.advanceTimersByTimeAsync(600))
      expect(screen.getByRole('button', { name: 'Copiar link' })).toBeVisible()
    } finally {
      vi.useRealTimers()
    }
  })

  it('mostra a tabela final quando a competição já terminou', async () => {
    mockFetch([
      makeMatch({
        status: 'finished',
        home_score: 2,
        away_score: 1,
        home_team_name: 'Brasil',
        away_team_name: 'Argentina',
      }),
    ])
    render(
      <StandingsTab competitionId="cup" sharedDraft={readStandingsDraftShare('#s=1.ztntfp.')} />,
    )

    expect(
      await screen.findByText('Este campeonato já terminou; não há jogos abertos para simular.'),
    ).toBeVisible()
    expect(screen.getByText('Brasil')).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Sortear' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Limpar' })).not.toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Tabela simulada' })).not.toBeInTheDocument()
  })

  it('reserva a caixa do simulador enquanto carrega o link compartilhado', () => {
    vi.spyOn(globalThis, 'fetch').mockReturnValue(new Promise(() => {}))
    const { container } = render(
      <StandingsTab competitionId="cup" sharedDraft={readStandingsDraftShare('#s=1.ztntfp.')} />,
    )
    expect(screen.getByText(/Carregando classificação/i)).toBeInTheDocument()
    expect(container.querySelector('[class*="shell"]')).toBeTruthy()
  })

  it('mostra mensagem própria quando o acesso à competição é recusado', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: false,
      status: 403,
      json: async () => ({}),
    } as Response)
    render(<StandingsTab competitionId="cup" sharedDraft={readStandingsDraftShare('#s=1.ztntfp.')} />)
    expect(
      await screen.findByText('Você não tem acesso a esta competição.'),
    ).toBeVisible()
  })
})
