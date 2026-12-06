import { describe, expect, it } from 'vitest'
import type { Match } from '../components/MatchCard/types'
import { LEAGUE, computeStandings } from './standings'
import { applyPicksToMatches, positionDeltas } from './standingsSimulation'

function match(
  id: string,
  home: string,
  away: string,
  score: [number, number] | null,
  start: string,
  status: Match['status'] = score ? 'finished' : 'scheduled',
): Match {
  return {
    id,
    start_time: start,
    status,
    home_score: score?.[0] ?? null,
    away_score: score?.[1] ?? null,
    phase: 'REGULAR_SEASON',
    round: '1',
    round_label: 'Rodada 1',
    group_name: null,
    home_team_id: home,
    home_team_name: home,
    home_team_short_name: home.toUpperCase(),
    home_team_logo: '',
    away_team_id: away,
    away_team_name: away,
    away_team_short_name: away.toUpperCase(),
    away_team_logo: '',
  }
}

const matches = [
  match('m1', 'pal', 'fla', [1, 0], '2026-11-01T19:00:00Z'),
  match('m2', 'bot', 'cor', [0, 0], '2026-11-01T21:00:00Z'),
  match('m3', 'fla', 'bot', null, '2026-12-07T19:00:00Z'),
  match('m4', 'cor', 'pal', null, '2026-12-07T21:00:00Z'),
]

describe('applyPicksToMatches', () => {
  it('usa o palpite nos jogos abertos e conta os que ficaram sem palpite', () => {
    const result = applyPicksToMatches(matches, new Map([['m3', { home: 3, away: 0 }]]))

    expect(result.simulated).toBe(1)
    expect(result.keptLive).toBe(0)
    expect(result.withoutPick).toBe(1)
    expect(result.matches.find((m) => m.id === 'm3')).toMatchObject({
      status: 'finished',
      home_score: 3,
      away_score: 0,
    })
    expect(result.matches.find((m) => m.id === 'm4')).toMatchObject({
      status: 'scheduled',
      home_score: null,
      away_score: null,
    })
  })

  it('não troca o placar de jogo encerrado, mesmo com palpite', () => {
    const result = applyPicksToMatches(matches, new Map([['m1', { home: 0, away: 5 }]]))

    expect(result.simulated).toBe(0)
    expect(result.keptLive).toBe(0)
    expect(result.withoutPick).toBe(2)
    expect(result.matches[0]).toBe(matches[0])
  })

  it('usa o palpite em jogo ao vivo quando ambos os placares ainda podem acontecer', () => {
    const liveMatch = match('live1', 'fla', 'bot', [1, 0], '2026-12-06T19:00:00Z', 'live')
    const result = applyPicksToMatches([liveMatch], new Map([['live1', { home: 2, away: 1 }]]))

    expect(result.simulated).toBe(1)
    expect(result.keptLive).toBe(0)
    expect(result.withoutPick).toBe(0)
    expect(result.matches[0]).toMatchObject({
      status: 'finished',
      home_score: 2,
      away_score: 1,
    })
  })

  it('aceita o palpite em jogo ao vivo quando coincide exatamente com o placar atual', () => {
    const liveMatch = match('live1', 'fla', 'bot', [1, 1], '2026-12-06T19:00:00Z', 'live')
    const result = applyPicksToMatches([liveMatch], new Map([['live1', { home: 1, away: 1 }]]))

    expect(result.simulated).toBe(1)
    expect(result.keptLive).toBe(0)
    expect(result.matches[0]).toMatchObject({
      status: 'finished',
      home_score: 1,
      away_score: 1,
    })
  })

  it('ignora palpite já ultrapassado pelo placar ao vivo do mandante e mantém o placar atual', () => {
    const liveMatch = match('live1', 'fla', 'bot', [2, 0], '2026-12-06T19:00:00Z', 'live')
    const result = applyPicksToMatches([liveMatch], new Map([['live1', { home: 1, away: 0 }]]))

    expect(result.simulated).toBe(0)
    expect(result.keptLive).toBe(1)
    expect(result.withoutPick).toBe(0)
    expect(result.matches[0]).toMatchObject({
      status: 'finished',
      home_score: 2,
      away_score: 0,
    })
  })

  it('ignora palpite já ultrapassado pelo placar ao vivo do visitante e mantém o placar atual', () => {
    const liveMatch = match('live1', 'fla', 'bot', [0, 2], '2026-12-06T19:00:00Z', 'live')
    const result = applyPicksToMatches([liveMatch], new Map([['live1', { home: 2, away: 1 }]]))

    expect(result.simulated).toBe(0)
    expect(result.keptLive).toBe(1)
    expect(result.withoutPick).toBe(0)
    expect(result.matches[0]).toMatchObject({
      status: 'finished',
      home_score: 0,
      away_score: 2,
    })
  })

  it('deixa jogo ao vivo sem palpite de fora sem transformar em 0x0', () => {
    const liveMatch = match('live1', 'fla', 'bot', [1, 0], '2026-12-06T19:00:00Z', 'live')
    const result = applyPicksToMatches([liveMatch], new Map())

    expect(result.simulated).toBe(0)
    expect(result.keptLive).toBe(0)
    expect(result.withoutPick).toBe(1)
    expect(result.matches[0]).toBe(liveMatch)
  })

  it('não simula jogo ao vivo sem os dois placares disponíveis', () => {
    const liveMatch = match('live1', 'fla', 'bot', null, '2026-12-06T19:00:00Z', 'live')
    const result = applyPicksToMatches([liveMatch], new Map([['live1', { home: 2, away: 1 }]]))

    expect(result.simulated).toBe(0)
    expect(result.unverifiedLive).toBe(1)
    expect(result.matches[0]).toBe(liveMatch)
  })
})

describe('positionDeltas', () => {
  it('mostra quanto cada time sobe ou cai na tabela simulada', () => {
    const current = computeStandings(matches).get(LEAGUE)!
    const picks = new Map([
      ['m3', { home: 3, away: 0 }],
      ['m4', { home: 2, away: 0 }],
    ])
    const simulated = computeStandings(applyPicksToMatches(matches, picks).matches).get(LEAGUE)!

    expect(current.map((t) => t.team_id)).toEqual(['pal', 'bot', 'cor', 'fla'])
    expect(simulated.map((t) => t.team_id)).toEqual(['cor', 'fla', 'pal', 'bot'])
    const deltas = positionDeltas(current, simulated)
    expect(deltas.get('cor')).toBe(2)
    expect(deltas.get('fla')).toBe(2)
    expect(deltas.get('pal')).toBe(-2)
    expect(deltas.get('bot')).toBe(-2)
  })
})
