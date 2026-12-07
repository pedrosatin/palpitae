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
import { readStandingsDraftShare, standingsDraftShareUrl } from './standingsDraftShare'
import { applyCrowdPreset, applyRandomPreset } from './standingsDraftPresets'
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
    expect(stepDraftScore(null, zero, 'home', -1)).toEqual(zero)
    expect(stepDraftScore(liveScore, liveScore, 'home', -1)).toEqual(liveScore)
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

  it('aceita um novo palpite depois de limpar um jogo que ainda não tinha palpite', () => {
    const empty = new Map()
    const overrides = new Map([[scheduled.id, pick]])
    const cleared = updateRoundDraft(
      overrides,
      draftMatches([scheduled], empty, overrides),
      'clear',
    )
    expect(cleared.has(scheduled.id)).toBe(false)
    expect(draftMatches([scheduled], new Map([[scheduled.id, pick]]), cleared)[0].score).toEqual(
      pick,
    )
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
        tooHigh: { home: 999, away: 0 },
        max: { home: 15, away: 15 },
      }),
    )
    expect([...readStandingsDraft(key)]).toEqual([
      ['ok', pick],
      ['empty', null],
      ['max', { home: 15, away: 15 }],
    ])
  })
})

const tally = (match: Match, home: number, away: number, locked: 0 | 1 = 1) => ({
  match_id: match.id,
  locked,
  predicted_home_score: home,
  predicted_away_score: away,
})

describe('Galera', () => {
  it('remove o ajuste se a Galera voltar ao placar base', () => {
    const overrides = new Map([[live.id, { home: 4, away: 1 }]])
    const games = draftMatches([live], new Map([[live.id, pick]]), overrides)

    expect(applyCrowdPreset(overrides, games, [tally(live, 2, 1)]).scores.size).toBe(0)
    expect(overrides.get(live.id)).toEqual({ home: 4, away: 1 })
  })

  it('aplica só o placar mais votado de um jogo iniciado e só conta palpites travados', () => {
    const overrides = new Map([[scheduled.id, pick]])
    const games = draftMatches([scheduled, live, finished], new Map(), overrides)
    const result = applyCrowdPreset(overrides, games, [
      tally(scheduled, 11, 7),
      tally(live, 7, 0, 0),
      tally(live, 7, 0, 0),
      tally(live, 7, 0, 0),
      tally(live, 2, 0),
      tally(live, 2, 0),
      tally(live, 1, 0),
      tally(finished, 9, 0),
    ])
    expect(result.scores).toEqual(
      new Map([
        [live.id, { home: 2, away: 0 }],
        [scheduled.id, pick],
      ]),
    )
    expect(result.message).toBe(
      '1 jogo com o placar mais palpitado do grupo. 1 jogo ainda não começou.',
    )
  })

  it('mantém o rascunho em empate nos dois sentidos e com placar inalcançável', () => {
    const unreachable = { ...live, id: 'unreachable' }
    const incomplete = { ...live, id: 'incomplete', away_score: null }
    const missing = { ...live, id: 'missing' }
    const aboveLimit = { ...live, id: 'above-limit' }
    const overrides = new Map([
      [live.id, pick],
      [unreachable.id, pick],
    ])
    const games = draftMatches(
      [live, unreachable, incomplete, missing, aboveLimit],
      new Map(),
      overrides,
    )
    const picks = [
      tally(live, 1, 0),
      tally(live, 3, 0),
      tally(unreachable, 0, 9),
      tally(incomplete, 2, 2),
      tally(missing, 2, 1, 0),
      tally(aboveLimit, 16, 0),
    ]
    for (const ordered of [picks, [...picks].reverse()]) {
      const result = applyCrowdPreset(overrides, games, ordered)
      expect(result.scores).toEqual(overrides)
      expect(result.message).toBe(
        [
          'Nenhum jogo preenchido pela Galera.',
          '1 jogo com empate na galera ficou como estava.',
          '1 jogo sem palpites liberados.',
          '1 jogo com placar mais palpitado acima do limite de 15 gols por time.',
          '1 jogo ao vivo sem placar completo.',
          '1 jogo em que o palpite mais popular já ficou para trás.',
        ].join(' '),
      )
    }
  })
})

function seededRandom(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 2 ** 32
  }
}

describe('Sortear', () => {
  it('remove o ajuste quando o sorteio volta ao placar base', () => {
    const overrides = new Map([[scheduled.id, pick]])
    const games = draftMatches(
      [scheduled],
      new Map([[scheduled.id, { home: 0, away: 0 }]]),
      overrides,
    )

    expect(applyRandomPreset(overrides, games, [], 0, () => 0).scores.size).toBe(0)
    expect(overrides.get(scheduled.id)).toEqual(pick)
  })

  it('usa os gols encerrados da competição, o mando e o tempo restante com semente fixa', () => {
    const historicHome = { ...finished, id: 'historic-home', home_score: 3, away_score: 2 }
    const historicAway = {
      ...finished,
      id: 'historic-away',
      home_team_id: 'PAL',
      away_team_id: 'FLA',
      home_score: 1,
      away_score: 2,
    }
    const incomplete = { ...live, id: 'incomplete', away_score: null }
    const late = { ...live, id: 'late', start_time: '2026-12-07T17:00:00Z' }
    const games = draftMatches([scheduled, live, late, incomplete, finished], new Map(), new Map())
    const history = [historicHome, historicAway, { ...live, home_score: 99 }]
    const now = Date.parse('2026-12-07T20:00:00Z')
    const result = applyRandomPreset(new Map(), games, history, now, seededRandom(42))

    expect([...result.scores]).toEqual([
      [scheduled.id, { home: 3, away: 1 }],
      [live.id, { home: 2, away: 3 }],
    ])
    expect(result.message).toBe(
      '3 jogos com placar sorteado pela média de gols. 1 jogo ao vivo sem placar completo.',
    )
  })

  it('usa médias de referência sem histórico e limita os gols ao teto da simulação', () => {
    const overrides = new Map([['other-round', pick]])
    const games = draftMatches([scheduled, finished], new Map(), overrides)
    const result = applyRandomPreset(overrides, games, [], 0, () => 0.999999)
    expect([...result.scores]).toEqual([
      ['other-round', pick],
      [scheduled.id, { home: 15, away: 15 }],
    ])
    const finishedOnly = applyRandomPreset(overrides, [games[1]], [])
    expect(finishedOnly.scores).toEqual(overrides)
    expect(finishedOnly.message).toBe('Nenhum jogo pôde ser sorteado.')
  })
})

describe('link do rascunho', () => {
  const context = {
    competitionId: '00000000-0000-4000-8000-000000000011',
    groupId: '00000000-0000-4000-8000-000000000012',
    groupName: 'Nome privado do grupo',
    competitionType: 'league' as const,
    competitionCode: 'BSA',
  }

  it('recria três rodadas inteiras em menos de 2.000 caracteres', () => {
    const matches = Array.from({ length: 30 }, (_, i) => ({
      ...scheduled,
      id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
      round: String(19 + Math.floor(i / 10)),
    }))
    const picks = new Map(matches.map(({ id }) => [id, { home: 15, away: 15 }]))
    const scenario = draftMatches(matches, picks, new Map())
    const url = new URL(standingsDraftShareUrl('https://palpitae.com.br', context, '21', scenario))
    expect(url.href.length).toBeLessThan(2000)
    expect(url.search).toBe('')
    expect(url.href).not.toContain('Nome')
    expect(readStandingsDraftShare(url.hash)).toEqual({
      scores: picks,
      round: '21',
      groupId: context.groupId,
      competitionCode: 'BSA',
      competitionType: 'league',
    })
  })

  it('copia só o cenário efetivo e dá prioridade aos resultados reais posteriores', () => {
    const matches = [scheduled, live, finished]
    const picks = new Map(matches.map(({ id }) => [id, pick]))
    const games = draftMatches(matches, picks, new Map([[scheduled.id, null]]))
    const url = new URL(standingsDraftShareUrl('https://palpitae.com.br', context, '19', games))
    const { scores } = readStandingsDraftShare(url.hash)
    expect(scores).toEqual(new Map([[live.id, pick]]))
    const later = { ...live, status: 'finished' as const, home_score: 4 }
    expect(applyDraftMatches(draftMatches([later], new Map(), scores!))).toEqual([later])
  })

  it('diferencia um link vazio de um formato desconhecido ou danificado', () => {
    const games = draftMatches([scheduled], new Map(), new Map())
    const url = new URL(standingsDraftShareUrl('https://palpitae.com.br', context, '19', games))
    expect(readStandingsDraftShare(url.hash).scores).toEqual(new Map())
    expect(readStandingsDraftShare(url.hash.replace('s=1.', 's=2.')).scores).toBeNull()
    expect(readStandingsDraftShare(url.hash.replace('s=1.', 's=1.x')).scores).toBeNull()
    expect(readStandingsDraftShare('#s=1.').scores).toBeNull()
  })

  it('recusa link forjado com placar acima do teto ou longo demais', () => {
    const fnv = (value: string) => {
      let hash = 2166136261
      for (const char of value) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619)
      return (hash >>> 0).toString(36)
    }
    const link = (encoded: string) => `#s=1.${fnv(encoded)}.${encoded}`
    expect(readStandingsDraftShare(link('m1:15:0')).scores).toEqual(
      new Map([['m1', { home: 15, away: 0 }]]),
    )
    expect(readStandingsDraftShare(link('m1:16:0')).scores).toBeNull()
    expect(readStandingsDraftShare(link('m1:999:0')).scores).toBeNull()
    const longo = Array.from({ length: 600 }, (_, i) => `m${i}:1:0`).join(',')
    expect(readStandingsDraftShare(link(longo)).scores).toBeNull()
  })
})
