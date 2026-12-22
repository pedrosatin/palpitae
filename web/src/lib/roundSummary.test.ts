import { describe, expect, it } from 'vitest'
import { makeMatch } from '../components/matchFixtures'
import type { Match } from '../components/MatchCard/types'
import {
  doubledExact,
  pickPoints,
  postponedNotice,
  rankRound,
  roundExactScorers,
  roundLanterns,
  roundLeaders,
  roundScope,
  tallyRound,
  type GroupRoundPick,
  type RoundPick,
} from './roundSummary'
import {
  doubledExactText,
  exactScorersText,
  highlightText,
  lanternText,
  roundHeadline,
} from './roundSummaryText'

function finished(id: string, home: number, away: number, overrides: Partial<Match> = {}) {
  return makeMatch({ id, status: 'finished', home_score: home, away_score: away, ...overrides })
}

function pick(matchId: string, home: number, away: number, points: number): RoundPick {
  return {
    match_id: matchId,
    predicted_home_score: home,
    predicted_away_score: away,
    points_awarded: points,
  }
}

const members = [
  { user_id: 'u1', display: 'Ana' },
  { user_id: 'u2', display: 'Bruno' },
  { user_id: 'u3', display: 'Carla' },
  { user_id: 'u4', display: 'Davi' },
  { user_id: 'u5', display: 'Eva' },
]

describe('roundScope', () => {
  it('abre o resumo com todos os jogos encerrados', () => {
    const scope = roundScope([finished('a', 1, 0), finished('b', 0, 0)])
    expect(scope?.finished).toHaveLength(2)
    expect(scope?.postponed).toBe(0)
  })

  it('abre o resumo parcial quando o resto da rodada está adiado', () => {
    const scope = roundScope([
      finished('a', 1, 0),
      makeMatch({ id: 'b', status: 'scheduled', postponed: 1 }),
    ])
    expect(scope?.finished).toHaveLength(1)
    expect(scope?.postponed).toBe(1)
  })

  it('não abre com jogo aberto, ao vivo ou remarcado', () => {
    expect(roundScope([finished('a', 1, 0), makeMatch({ id: 'b' })])).toBeNull()
    expect(roundScope([finished('a', 1, 0), makeMatch({ id: 'b', status: 'live' })])).toBeNull()
  })

  it('não abre quando só há jogo adiado ou a rodada está vazia', () => {
    expect(roundScope([makeMatch({ id: 'a', postponed: 1 })])).toBeNull()
    expect(roundScope([])).toBeNull()
  })

  it('deixa o mata-mata de fora', () => {
    expect(roundScope([finished('a', 1, 0, { round: 'SEMI_FINALS' })])).toBeNull()
    expect(roundScope([finished('a', 1, 0, { tie_role: 'leg2' })])).toBeNull()
    expect(roundScope([finished('a', 1, 1, { decides_on_penalties: true })])).toBeNull()
  })
})

describe('tallyRound', () => {
  const matches = [
    finished('a', 2, 1),
    finished('b', 0, 0),
    finished('c', 1, 3),
    finished('d', 1, 0),
  ]

  it('conta pontos, exatos, resultados certos e jogos sem palpite', () => {
    const tally = tallyRound(
      matches,
      [pick('a', 2, 1, 3), pick('b', 1, 1, 1), pick('c', 2, 0, 0)],
      3,
    )
    expect(tally).toEqual({ points: 4, exact: 1, correct: 1, missed: 1 })
  })

  it('soma pênalti e classificado como o chip do card', () => {
    expect(pickPoints({ ...pick('a', 1, 0, 3), penalty_points: 1, classified_points: 2 })).toBe(6)
  })

  it('ignora palpites de jogos fora dos encerrados', () => {
    const tally = tallyRound([finished('a', 1, 0)], [pick('a', 1, 0, 3), pick('x', 1, 0, 3)], 3)
    expect(tally.points).toBe(3)
  })

  it('num grupo só de resultado, todo acerto é resultado certo', () => {
    const tally = tallyRound([finished('a', 2, 0)], [pick('a', 1, 0, 1)], 0)
    expect(tally).toMatchObject({ exact: 0, correct: 1 })
  })
})

describe('rankRound', () => {
  const finishedMatches = [finished('a', 1, 0), finished('b', 2, 2)]
  const picks: GroupRoundPick[] = [
    { user_id: 'u1', ...pick('a', 1, 0, 3) },
    { user_id: 'u1', ...pick('b', 0, 0, 1) },
    { user_id: 'u2', ...pick('a', 1, 0, 3) },
    { user_id: 'u2', ...pick('b', 0, 0, 1) },
    { user_id: 'u3', ...pick('a', 2, 0, 1) },
    { user_id: 'u3', ...pick('aberto', 1, 0, 3) },
  ]

  it('empate divide a colocação e quem não palpitou fica com 0', () => {
    const standings = rankRound(finishedMatches, picks, members, 'u3', 3)
    expect(standings.map((s) => [s.display, s.points, s.position])).toEqual([
      ['Ana', 4, 1],
      ['Bruno', 4, 1],
      ['Carla', 1, 3],
      ['Davi', 0, 4],
      ['Eva', 0, 4],
    ])
    expect(standings.find((s) => s.isYou)?.display).toBe('Carla')
  })

  it('o destaque lista os empatados no topo', () => {
    const leaders = roundLeaders(rankRound(finishedMatches, picks, members, 'u3', 3))
    expect(leaders.map((l) => l.display)).toEqual(['Ana', 'Bruno'])
  })

  it('sem pontuação não há destaque', () => {
    const standings = rankRound(finishedMatches, [], members, 'u1', 3)
    expect(roundLeaders(standings)).toEqual([])
    expect(highlightText(roundLeaders(standings))).toBeNull()
  })

  it('a lanterna é quem fez menos pontos quando há diferença', () => {
    const standings = rankRound(finishedMatches, picks, members, 'u3', 3)
    expect(roundLanterns(standings).map((l) => l.display)).toEqual(['Davi', 'Eva'])
  })

  it('sem diferença de pontos não há lanterna', () => {
    const standings = rankRound(finishedMatches, [], members, 'u1', 3)
    expect(roundLanterns(standings)).toEqual([])
  })

  it('grupo solo não tem lanterna', () => {
    const standings = rankRound(
      finishedMatches,
      [{ user_id: 'u1', ...pick('a', 1, 0, 3) }],
      [{ user_id: 'u1', display: 'Ana' }],
      'u1',
      3,
    )
    expect(roundLanterns(standings)).toEqual([])
  })

  it('lista quem cravou placar na rodada', () => {
    const standings = rankRound(finishedMatches, picks, members, 'u3', 3)
    expect(roundExactScorers(standings).map((s) => [s.display, s.exact])).toEqual([
      ['Ana', 1],
      ['Bruno', 1],
    ])
  })

  it('grupo que não pontua placar exato não tem frase de cravada', () => {
    const standings = rankRound(finishedMatches, picks, members, 'u3', 0)
    expect(exactScorersText(roundExactScorers(standings), 0)).toBeNull()
  })
})

describe('roundHeadline', () => {
  const base = { correct: 0, missed: 0, position: 1 }
  const row = (display: string, points: number, exact = 0, isYou = false) => ({
    ...base,
    user_id: display,
    display,
    points,
    exact,
    isYou,
  })
  const own = { points: 4, exact: 1, correct: 0, missed: 0 }

  it('resume o rei e quantos cravaram', () => {
    expect(roundHeadline([row('Ana', 7, 2), row('Bruno', 3, 1), row('Carla', 0)], own, 3)).toBe(
      'Rei: Ana · 2 cravaram',
    )
  })

  it('empate no topo vira reis, com quem vê primeiro', () => {
    expect(roundHeadline([row('Ana', 7, 1), row('Bia', 7, 0, true)], own, 3)).toBe(
      'Reis: você e Ana · 1 cravou',
    )
  })

  it('sem pontuação não há rei e ninguém cravou', () => {
    expect(roundHeadline([row('Ana', 0), row('Bia', 0)], own, 3)).toBe('Ninguém cravou')
  })

  it('grupo que não pontua placar exato não diz que ninguém cravou', () => {
    expect(roundHeadline([row('Ana', 2), row('Bia', 0)], own, 0)).toBe('Rei: Ana')
    expect(roundHeadline([row('Ana', 0), row('Bia', 0)], own, 0)).toBe('Você fez 4 pontos')
  })

  it('sem o grupo, mostra os pontos de quem vê', () => {
    expect(roundHeadline(null, own, 3)).toBe('Você fez 4 pontos')
  })
})

describe('highlightText', () => {
  const base = { exact: 0, correct: 0, missed: 0, position: 1 }
  const row = (display: string, points: number, isYou = false, exact = 0) => ({
    ...base,
    user_id: display,
    display,
    points,
    isYou,
    exact,
  })

  it('um líder leva o título', () => {
    expect(highlightText([row('Ana', 7)])).toBe('Ana levou o título de rei da rodada, com 7 pontos')
  })

  it('chama quem vê de você', () => {
    expect(highlightText([row('Ana', 1, true)])).toBe(
      'Você levou o título de rei da rodada, com 1 ponto',
    )
  })

  it('no empate, os líderes dividem o título e quem vê vem primeiro', () => {
    expect(highlightText([row('Ana', 7), row('Bruno', 7, true)])).toBe(
      'Você e Ana dividiram o título de rei da rodada, com 7 pontos',
    )
  })

  it('sem líder não há frase', () => {
    expect(highlightText([])).toBeNull()
  })

  it('empate lista até 3 nomes e resume o resto', () => {
    expect(highlightText([row('Ana', 9), row('Bruno', 9), row('Carla', 9)])).toBe(
      'Ana, Bruno e Carla dividiram o título de rei da rodada, com 9 pontos',
    )
    expect(
      highlightText([
        row('Ana', 9),
        row('Bruno', 9),
        row('Carla', 9),
        row('Davi', 9),
        row('Eva', 9),
      ]),
    ).toBe('Ana, Bruno, Carla e mais 2 dividiram o título de rei da rodada, com 9 pontos')
  })
})

describe('lanternText', () => {
  const row = (display: string, points: number, isYou = false) => ({
    user_id: display,
    display,
    points,
    position: 4,
    isYou,
    exact: 0,
    correct: 0,
    missed: 0,
  })

  it('um lanterna fica sozinho na frase', () => {
    expect(lanternText([row('Davi', 0)])).toBe(
      'Davi ficou com a lanterna da rodada, com 0 pontos',
    )
  })

  it('empate no fundo e você vem primeiro', () => {
    expect(lanternText([row('Davi', 0), row('Eva', 0, true)])).toBe(
      'Você e Davi ficaram com a lanterna da rodada, com 0 pontos',
    )
  })

  it('sem lanterna não há frase', () => {
    expect(lanternText([])).toBeNull()
  })
})

describe('exactScorersText', () => {
  const row = (display: string, exact: number, isYou = false) => ({
    user_id: display,
    display,
    points: exact * 3,
    position: 1,
    isYou,
    exact,
    correct: 0,
    missed: 0,
  })

  it('lista quem cravou e o total de placares', () => {
    expect(exactScorersText([row('Ana', 2), row('Bruno', 1, true)], 3)).toBe(
      'Você e Ana cravaram 3 placares exatos',
    )
  })

  it('um só crava no singular', () => {
    expect(exactScorersText([row('Ana', 1)], 3)).toBe('Ana cravou 1 placar exato')
  })

  it('sem cravada deixa o estado explícito', () => {
    expect(exactScorersText([], 3)).toBe('Ninguém cravou o placar nesta rodada')
  })
})

describe('postponedNotice', () => {
  it('fala no singular e no plural', () => {
    expect(postponedNotice(0)).toBeNull()
    expect(postponedNotice(1)).toBe('1 jogo adiado ainda vale pontos')
    expect(postponedNotice(2)).toBe('2 jogos adiados ainda valem pontos')
  })
})

describe('doubledExact', () => {
  const matches = [
    finished('m1', 2, 1, { home_team_name: 'Flamengo', away_team_name: 'Palmeiras' }),
    finished('m2', 0, 0),
  ]

  it('acha o jogo em dobro cravado e soma os pontos com o ×2', () => {
    const hit = doubledExact(
      matches,
      [{ ...pick('m1', 2, 1, 3), multiplier: 2 }, pick('m2', 0, 0, 3)],
      3,
    )
    expect(hit?.match.id).toBe('m1')
    expect(hit?.points).toBe(6)
    expect(doubledExactText(hit!)).toBe(
      'Você cravou o jogo em dobro: Flamengo 2 x 1 Palmeiras, 6 pontos',
    )
  })

  it('não comemora o dobro que só acertou o resultado', () => {
    expect(doubledExact(matches, [{ ...pick('m1', 1, 0, 1), multiplier: 2 }], 3)).toBeNull()
  })

  it('não comemora o placar cravado fora do jogo em dobro', () => {
    expect(doubledExact(matches, [pick('m1', 2, 1, 3), pick('m2', 0, 0, 3)], 3)).toBeNull()
  })

  it('grupo só de resultado não tem cravada', () => {
    expect(doubledExact(matches, [{ ...pick('m1', 2, 1, 1), multiplier: 2 }], 0)).toBeNull()
  })

  it('jogo em dobro ainda sem resultado fica de fora', () => {
    expect(
      doubledExact([finished('m3', 1, 1)], [{ ...pick('m1', 2, 1, 3), multiplier: 2 }], 3),
    ).toBeNull()
  })
})
