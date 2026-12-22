import { describe, expect, it } from 'vitest'
import type { Match, Prediction } from '../components/MatchCard/types'
import {
  MAX_CARD_PICKS,
  buildRoundPicksShareCardData,
  cardRowHeight,
  drawRoundPicksShareCard,
  pickPenaltyLine,
  rowsStart,
  roundPicksShareFileName,
  roundPicksShareText,
} from './roundPicksShareCard'

function match(id: string, home: string, away: string, logo = `https://cdn/${home}.png`): Match {
  return {
    id,
    start_time: '2026-12-12T19:00:00Z',
    status: 'scheduled',
    home_score: null,
    away_score: null,
    phase: 'league',
    round: '12',
    round_label: 'Rodada 12',
    group_name: null,
    home_team_id: `${id}-h`,
    home_team_name: home,
    home_team_short_name: home.slice(0, 3).toUpperCase(),
    home_team_logo: logo,
    away_team_id: `${id}-a`,
    away_team_name: away,
    away_team_short_name: away.slice(0, 3).toUpperCase(),
    away_team_logo: '',
  }
}

function pick(
  matchId: string,
  home: number,
  away: number,
  penalty: 'home' | 'away' | null = null,
): Prediction {
  return {
    id: `p-${matchId}`,
    match_id: matchId,
    predicted_home_score: home,
    predicted_away_score: away,
    predicted_penalty_winner: penalty,
    points_awarded: 0,
    locked: false,
    updated_at: '2026-12-10T12:00:00Z',
  }
}

const matches = [
  match('m1', 'Flamengo', 'Palmeiras'),
  match('m2', 'Grêmio', 'Internacional'),
  match('m3', 'Bahia', 'Vitória'),
]

function build(
  predictions: Prediction[],
  overrides: Partial<Parameters<typeof buildRoundPicksShareCardData>[0]> = {},
) {
  return buildRoundPicksShareCardData({
    groupName: 'Os Craques',
    roundLabel: 'Rodada 12',
    matches,
    predictions: new Map(predictions.map((p) => [p.match_id, p])),
    origin: 'https://palpitae.com.br',
    ...overrides,
  })
}

describe('buildRoundPicksShareCardData', () => {
  it('lista só os jogos com palpite, na ordem da rodada', () => {
    const data = build([pick('m3', 0, 0), pick('m1', 2, 1)])
    expect(data?.picks.map((p) => [p.home.name, p.homeScore, p.awayScore, p.away.name])).toEqual([
      ['Flamengo', 2, 1, 'Palmeiras'],
      ['Bahia', 0, 0, 'Vitória'],
    ])
    expect(data?.hidden).toBe(0)
    expect(data?.domain).toBe('palpitae.com.br')
  })

  it('leva escudo e sigla; escudo vazio vira null', () => {
    const data = build([pick('m1', 2, 1)])
    expect(data?.picks[0].home).toEqual({
      name: 'Flamengo',
      shortName: 'FLA',
      logo: 'https://cdn/Flamengo.png',
    })
    expect(data?.picks[0].away.logo).toBeNull()
  })

  it('time sem sigla usa o começo do nome', () => {
    const semSigla = { ...matches[0], home_team_short_name: null } as unknown as Match
    const data = build([pick('m1', 2, 1)], { matches: [semSigla] })
    expect(data?.picks[0].home.shortName).toBe('FLA')
  })

  it('sem palpite na rodada não há cartão', () => {
    expect(build([])).toBeNull()
    expect(build([pick('fora-da-rodada', 1, 0)])).toBeNull()
  })

  it('pênaltis só contam quando o placar palpitado é empate', () => {
    const data = build([pick('m1', 1, 1, 'away'), pick('m2', 2, 0, 'home')])
    expect(data?.picks.map((p) => p.penaltyWinner)).toEqual(['away', null])
    expect(pickPenaltyLine(data!.picks[0])).toBe('PAL nos pênaltis')
    expect(pickPenaltyLine(data!.picks[1])).toBeNull()
  })

  it('corta em MAX_CARD_PICKS e conta o resto', () => {
    const many = Array.from({ length: MAX_CARD_PICKS + 3 }, (_, i) =>
      match(`x${i}`, `Time ${i}`, `Rival ${i}`),
    )
    const data = build(
      many.map((m) => pick(m.id, 1, 0)),
      { matches: many },
    )
    expect(data?.picks).toHaveLength(MAX_CARD_PICKS)
    expect(data?.hidden).toBe(3)
  })
})

describe('texto e arquivo', () => {
  it('convida pelo link do grupo quando existe', () => {
    const data = build([pick('m1', 2, 1), pick('m2', 0, 0)], {
      groupLink: 'https://palpitae.com.br/convite/ABCD-EF23',
    })!
    expect(roundPicksShareText(data)).toBe(
      'Já fiz meus palpites da rodada 12 no bolão "Os Craques" no Palpitae. Quem crava mais? Entra com a gente: https://palpitae.com.br/convite/ABCD-EF23',
    )
  })

  it('sem link, termina no domínio e usa o singular', () => {
    const data = build([pick('m1', 2, 1)])!
    expect(roundPicksShareText(data)).toBe(
      'Já fiz meu palpite da rodada 12 no bolão "Os Craques" no Palpitae. Quem crava mais? palpitae.com.br',
    )
  })

  it('o texto não carrega placar nem dado de outros membros', () => {
    const data = build([pick('m1', 2, 1)])!
    expect(roundPicksShareText(data)).not.toMatch(/\d+ ?[x×] ?\d+/)
  })

  it('nomeia o arquivo palpitae-palpite-<rodada>.png', () => {
    expect(roundPicksShareFileName('Rodada 12')).toBe('palpitae-palpite-rodada-12.png')
    expect(roundPicksShareFileName('Oitavas de final')).toBe(
      'palpitae-palpite-oitavas-de-final.png',
    )
  })
})

function recordingContext() {
  const draws: { text: string; color: unknown }[] = []
  const images: unknown[] = []
  const state: Record<string, unknown> = {
    measureText: (t: string) => ({ width: t.length * 10 }),
    fillText: (text: string) => draws.push({ text, color: state.fillStyle }),
    drawImage: (image: unknown) => images.push(image),
  }
  const ctx = new Proxy(state, {
    get: (target, prop: string) => target[prop] ?? (() => undefined),
    set: (target, prop: string, value) => {
      target[prop] = value
      return true
    },
  }) as unknown as CanvasRenderingContext2D
  return { ctx, draws, images }
}

describe('drawRoundPicksShareCard', () => {
  it('desenha título, rodada, times, placares e o link do grupo', () => {
    const { ctx, draws } = recordingContext()
    const data = build([pick('m1', 2, 1), pick('m2', 1, 1, 'home')], {
      groupLink: 'https://palpitae.com.br/convite/ABCD-EF23',
    })!
    drawRoundPicksShareCard(ctx, data)
    const texts = draws.map((d) => d.text)
    expect(texts).toEqual(
      expect.arrayContaining([
        'Os Craques',
        'MEUS PALPITES',
        'RODADA 12',
        'Flamengo',
        'Palmeiras',
        '2 × 1',
        '1 × 1',
        'GRÊ nos pênaltis',
        'palpitae.com.br/convite/ABCD-EF23',
      ]),
    )
  })

  it('usa o escudo carregado e cai na sigla quando falta', () => {
    const { ctx, draws, images } = recordingContext()
    const data = build([pick('m1', 2, 1)])!
    const crest = { crest: 'Flamengo' } as unknown as CanvasImageSource
    drawRoundPicksShareCard(ctx, data, new Map([['https://cdn/Flamengo.png', crest]]))
    expect(images).toEqual([crest])
    expect(draws.map((d) => d.text)).toContain('PAL')
    expect(draws.map((d) => d.text)).not.toContain('FLA')
  })

  it('avisa quantos palpites ficaram fora do cartão', () => {
    const many = Array.from({ length: MAX_CARD_PICKS + 2 }, (_, i) =>
      match(`x${i}`, `Time ${i}`, `Rival ${i}`),
    )
    const { ctx, draws } = recordingContext()
    drawRoundPicksShareCard(
      ctx,
      build(
        many.map((m) => pick(m.id, 0, 1)),
        { matches: many },
      )!,
    )
    expect(draws.map((d) => d.text)).toContain('+ 2 palpites no app')
  })

  it('as linhas cabem entre o título e o rodapé', () => {
    expect(cardRowHeight(1)).toBe(112)
    expect(cardRowHeight(MAX_CARD_PICKS + 1) * (MAX_CARD_PICKS + 1)).toBeLessThanOrEqual(820)
  })

  it('poucos palpites ficam centralizados entre o título e o rodapé', () => {
    const top = rowsStart(2, cardRowHeight(2))
    const bottom = top + 2 * cardRowHeight(2)
    expect(top - 330).toBe(1150 - bottom)
    expect(rowsStart(MAX_CARD_PICKS + 1, cardRowHeight(MAX_CARD_PICKS + 1))).toBeGreaterThanOrEqual(
      330,
    )
  })
})
