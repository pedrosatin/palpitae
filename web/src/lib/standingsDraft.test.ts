import { beforeEach, describe, expect, it } from 'vitest'
import type { Match } from '../components/MatchCard/types'
import {
  applyDraftMatches,
  canStepScore,
  draftMatches,
  draftScore,
  stepDraftRound,
  stepDraftScore,
  updateRoundDraft,
} from './standingsDraft'
import { readStandingsDraft, standingsDraftKey, writeStandingsDraft } from './standingsDraftStorage'
import type { PickScore } from './standingsSimulation'

const scheduled: Match = {
  id: 'scheduled',
  start_time: '2026-12-07T19:00:00Z',
  status: 'scheduled',
  home_score: null,
  away_score: null,
  phase: 'REGULAR_SEASON',
  round: '19',
  round_label: 'Rodada 19',
  group_name: null,
  home_team_id: 'FLA',
  home_team_name: 'Flamengo',
  home_team_short_name: 'FLA',
  home_team_logo: '',
  away_team_id: 'PAL',
  away_team_name: 'Palmeiras',
  away_team_short_name: 'PAL',
  away_team_logo: '',
}

const live: Match = { ...scheduled, id: 'live', status: 'live', home_score: 1, away_score: 0 }
const finished: Match = { ...live, id: 'finished', status: 'finished', home_score: 3 }
const pick = { home: 2, away: 1 }
const liveScore = { home: 1, away: 0 }

describe('rascunho da tabela', () => {
  it.each([
    [scheduled, null, null],
    [scheduled, pick, pick],
    [live, null, liveScore],
    [live, pick, pick],
    [live, { home: 0, away: 4 }, liveScore],
    [{ ...live, away_score: null }, pick, null],
    [finished, pick, { home: 3, away: 0 }],
  ])('preenche $id com o placar disponível e possível', (match, prediction, expected) => {
    expect(draftScore(match, prediction)).toEqual(expected)
  })

  it('abre um placar vazio com + e respeita o piso e o teto dos dois lados', () => {
    const zero = { home: 0, away: 0 }
    expect(canStepScore(null, zero, 'home', -1)).toBe(false)
    expect(canStepScore(null, zero, 'away', 1)).toBe(true)
    expect(stepDraftScore(null, zero, 'away', 1)).toEqual({ home: 0, away: 1 })
    expect(canStepScore(liveScore, liveScore, 'home', -1)).toBe(false)
    expect(canStepScore(pick, liveScore, 'home', -1)).toBe(true)
    expect(stepDraftScore(pick, liveScore, 'home', -1)).toEqual({ home: 1, away: 1 })
    expect(stepDraftScore({ home: 14, away: 0 }, zero, 'home', 1)).toEqual({ home: 15, away: 0 })
    expect(canStepScore({ home: 15, away: 0 }, zero, 'home', 1)).toBe(false)
  })

  it('navega para a rodada vizinha disponível, sem passar das extremidades', () => {
    const rounds = ['18', '19', '21']
    expect(stepDraftRound(rounds, '19', -1)).toBe('18')
    expect(stepDraftRound(rounds, '19', 1)).toBe('21')
    expect(stepDraftRound(rounds, '18', -1)).toBe('18')
    expect(stepDraftRound(rounds, '21', 1)).toBe('21')
  })

  it('limpa só a rodada exibida e restaura os palpites sem alterá-los', () => {
    const picks = new Map([
      [scheduled.id, pick],
      [live.id, pick],
    ])
    const other = { ...scheduled, id: 'other', round: '20' }
    const overrides = new Map([
      [other.id, pick],
      [live.id, { home: 4, away: 0 }],
    ])
    const matches = [scheduled, live, finished]
    const cleared = updateRoundDraft(overrides, draftMatches(matches, picks, overrides), 'clear')
    const clearedGames = draftMatches([...matches, other], picks, cleared)
    expect(clearedGames.map(({ score }) => score)).toEqual([
      null,
      liveScore,
      { home: 3, away: 0 },
      pick,
    ])
    expect(clearedGames.map(({ adjusted }) => adjusted)).toEqual([true, true, false, true])
    expect(applyDraftMatches(clearedGames)[0]).toBe(scheduled)
    expect(applyDraftMatches(clearedGames)[1]).toMatchObject({ status: 'finished', home_score: 1 })

    const restored = updateRoundDraft(cleared, clearedGames.slice(0, 3), 'picks')
    expect([...restored]).toEqual([[other.id, pick]])
    expect(
      draftMatches(matches, picks, restored)
        .slice(0, 2)
        .map(({ score }) => score),
    ).toEqual([pick, pick])
    expect(picks).toEqual(
      new Map([
        [scheduled.id, pick],
        [live.id, pick],
      ]),
    )
    expect(matches[1]).toMatchObject({ status: 'live', home_score: 1 })
  })

  it('prioriza gols reais que chegaram depois e o resultado real ao encerrar', () => {
    const overrides = new Map([[live.id, pick]])
    const newerLive = { ...live, home_score: 3 }
    const ended = { ...newerLive, status: 'finished' as const, away_score: 4 }
    const games = draftMatches([newerLive, ended], new Map(), overrides)
    expect(games.map(({ score, adjusted }) => [score, adjusted])).toEqual([
      [{ home: 3, away: 0 }, false],
      [{ home: 3, away: 4 }, false],
    ])
    expect(applyDraftMatches(games)[1]).toBe(ended)
  })
})

describe('armazenamento do rascunho', () => {
  const key = standingsDraftKey('user', 'group', 'brasileirao-2026')
  beforeEach(() => localStorage.clear())

  it('persiste ajustes e limpezas por usuário, grupo e edição, e remove ao restaurar tudo', () => {
    const saved = new Map<string, PickScore | null>([
      ['scheduled', pick],
      ['live', null],
    ])
    writeStandingsDraft(key, saved)
    expect(readStandingsDraft(key)).toEqual(saved)
    expect(readStandingsDraft(standingsDraftKey('other', 'group', 'brasileirao-2026')).size).toBe(0)
    expect(readStandingsDraft(standingsDraftKey('user', 'other', 'brasileirao-2026')).size).toBe(0)
    expect(readStandingsDraft(standingsDraftKey('user', 'group', 'brasileirao-2027')).size).toBe(0)
    writeStandingsDraft(key, new Map())
    expect(localStorage.getItem(key)).toBeNull()
  })

  it('ignora dados locais inválidos', () => {
    localStorage.setItem(key, 'invalid JSON')
    expect(readStandingsDraft(key).size).toBe(0)
    localStorage.setItem(key, '[]')
    expect(readStandingsDraft(key).size).toBe(0)
    localStorage.setItem(
      key,
      JSON.stringify({
        ok: pick,
        string: { home: '1', away: 0 },
        fraction: { home: 1, away: 1.2 },
        negative: { home: -1, away: 0 },
        empty: null,
        array: [2, 1],
      }),
    )
    expect([...readStandingsDraft(key)]).toEqual([
      ['ok', pick],
      ['empty', null],
    ])
  })
})
