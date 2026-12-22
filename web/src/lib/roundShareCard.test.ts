import { describe, expect, it } from 'vitest'
import {
  buildRoundShareCardData,
  cardName,
  drawRoundShareCard,
  roundShareFileName,
  roundShareText,
} from './roundShareCard'
import type { DoubledExact, RoundStanding } from './roundSummary'
import { makeMatch } from '../components/matchFixtures'
import { ASH, LIME, SHARE_CARD_HEIGHT, SHARE_CARD_WIDTH } from './shareCardParts'

function standing(
  display: string,
  points: number,
  position: number,
  isYou = false,
  exact = 1,
): RoundStanding {
  return { user_id: display, display, points, position, isYou, exact, correct: 2, missed: 0 }
}

const standings = [
  standing('Ana Souza', 12, 1, false, 2),
  standing('Bruno Lima', 9, 2, false, 1),
  standing('Carla Dias', 7, 3, false, 0),
  standing('ab***@gmail.com', 4, 4, true, 1),
  standing('Davi Rocha', 1, 5, false, 0),
]

const leaderInput = {
  standings: [standing('Ana Souza', 12, 1, true, 2), standing('Bruno Lima', 9, 2, false, 0)],
  self: { points: 12, exact: 2, correct: 2, missed: 0, position: 1 },
}

function build(overrides: Partial<Parameters<typeof buildRoundShareCardData>[0]> = {}) {
  return buildRoundShareCardData({
    groupName: 'Realidade do BR',
    roundLabel: 'Rodada 34',
    standings,
    self: { points: 4, exact: 1, correct: 2, missed: 0, position: 4 },
    postponed: 0,
    pointsExact: 3,
    origin: 'https://palpitae.com.br',
    ...overrides,
  })
}

describe('buildRoundShareCardData', () => {
  it('monta rei, lanterna e quem cravou com primeiro nome', () => {
    const data = build()
    expect(data.kingLine).toBe('Ana · 12 pontos')
    expect(data.lanternLine).toBe('Davi · 1 ponto')
    expect(data.exactLine).toBe('Você, Ana e Bruno')
    expect(data.total).toBe(5)
    expect(data.domain).toBe('palpitae.com.br')
  })

  it('nunca leva e-mail de membro para a imagem', () => {
    const data = build({
      standings: [standing('ab***@gmail.com', 12, 1, false, 1), ...standings.slice(1)],
    })
    expect(JSON.stringify(data)).not.toContain('@')
    expect(data.kingLine).toContain('Palpiteiro')
  })

  it('marca quem compartilha quando está entre os líderes', () => {
    expect(build(leaderInput).isRoundLeader).toBe(true)
  })

  it('marca quem compartilha também no empate', () => {
    const tied = build({
      standings: [
        standing('Ana Souza', 12, 1, false, 1),
        standing('Bruno Lima', 12, 1, true, 1),
      ],
      self: { points: 12, exact: 1, correct: 2, missed: 0, position: 1 },
    })
    expect(tied.isRoundLeader).toBe(true)
  })

  it('não marca quem ficou fora da liderança', () => {
    expect(build().isRoundLeader).toBe(false)
  })

  it('marca a lanterna de quem ficou por último', () => {
    const data = build({
      standings: [
        standing('Ana Souza', 12, 1, false, 1),
        standing('Bruno Lima', 1, 2, true, 0),
      ],
      self: { points: 1, exact: 0, correct: 0, missed: 2, position: 2 },
    })
    expect(data.isRoundLantern).toBe(true)
    expect(data.lanternLine).toBe('Você · 1 ponto')
  })

  it('não marca ninguém quando a rodada não teve pontos', () => {
    const data = build({
      standings: [standing('Ana Souza', 0, 1, true, 0), standing('Bruno Lima', 0, 1, false, 0)],
      self: { points: 0, exact: 0, correct: 0, missed: 2, position: 1 },
    })
    expect(data.isRoundLeader).toBe(false)
    expect(data.kingLine).toBeNull()
    expect(data.lanternLine).toBeNull()
    expect(data.exactLine).toBe('Ninguém cravou o placar')
  })

  it('leva o aviso do jogo adiado', () => {
    expect(build({ postponed: 1 }).notice).toBe('1 jogo adiado ainda vale pontos')
    expect(build().notice).toBeNull()
  })
})

describe('textos do cartão', () => {
  it('cardName usa o primeiro nome', () => {
    expect(cardName('Ana Souza')).toBe('Ana')
    expect(cardName('x***@y.com')).toBe('Palpiteiro')
  })

  it('texto e nome de arquivo', () => {
    expect(roundShareText(build())).toBe(
      'Fiz 4 pontos na rodada 34 do bolão "Realidade do BR" no Palpitae. Fiquei em 4º de 5. palpitae.com.br',
    )
    expect(roundShareFileName('Rodada 34')).toBe('palpitae-rodada-34.png')
    expect(roundShareFileName('Rodada única')).toBe('palpitae-rodada-unica.png')
  })

  it('o texto de quem lidera menciona o título', () => {
    expect(roundShareText(build(leaderInput))).toBe(
      'Fiz 12 pontos na rodada 34 do bolão "Realidade do BR" no Palpitae. Fiquei em 1º de 2. Levei o título de rei da rodada. palpitae.com.br',
    )
  })

  it('o texto da lanterna e da rodada sem cravada ficam explícitos', () => {
    const lantern = build({
      standings: [
        standing('Ana Souza', 12, 1, false, 1),
        standing('Bruno Lima', 1, 2, true, 0),
      ],
      self: { points: 1, exact: 0, correct: 0, missed: 2, position: 2 },
    })
    expect(roundShareText(lantern)).toContain('Fiquei com a lanterna.')

    const emptyExact = build({
      standings: [
        standing('Ana Souza', 5, 1, false, 0),
        standing('Bruno Lima', 1, 2, true, 0),
      ],
      self: { points: 1, exact: 0, correct: 1, missed: 0, position: 2 },
    })
    expect(roundShareText(emptyExact)).toContain('Ninguém cravou o placar.')
  })
})

function recordingContext() {
  const draws: { text: string; y: number; color: unknown }[] = []
  const state: Record<string, unknown> = {
    measureText: (t: string) => ({ width: t.length * 10 }),
    fillText: (text: string, _x: number, y: number) =>
      draws.push({ text, y, color: state.fillStyle }),
  }
  const ctx = new Proxy(state, {
    get: (target, prop: string) => target[prop] ?? (() => undefined),
    set: (target, prop: string, value) => {
      target[prop] = value
      return true
    },
  }) as unknown as CanvasRenderingContext2D
  return { ctx, draws }
}

describe('drawRoundShareCard', () => {
  it.each([3, 8])('desenha e compartilha a sequência %i sem recalcular', (streak) => {
    const { ctx, draws } = recordingContext()
    const data = build({ streak })
    const label = `${streak} rodadas seguidas com pelo menos 80% dos jogos exigidos palpitados`
    const [sequence, rule] = label.split(' com ')
    drawRoundShareCard(ctx, data)
    expect(draws.map((d) => d.text)).toEqual(expect.arrayContaining([sequence, `com ${rule}`]))
    const ruleDraw = draws.find((d) => d.text === `com ${rule}`)
    expect(ruleDraw?.y).toBeLessThan(840)
    expect(roundShareText(data)).toContain(label)
  })

  it.each([0, 1, 2])('omite a sequência %i abaixo do mínimo no cartão e no texto', (streak) => {
    const { ctx, draws } = recordingContext()
    const data = build({ streak })
    drawRoundShareCard(ctx, data)
    expect(draws.map((d) => d.text).join(' ')).not.toContain('80%')
    expect(roundShareText(data)).not.toContain('80%')
  })

  it('desenha o título do líder em lime, entre o divisor do topo e o nome da rodada', () => {
    const { ctx, draws } = recordingContext()
    drawRoundShareCard(ctx, build(leaderInput))

    const band = draws.filter((d) => d.y > 158 + 40 && d.y < 280 - 34)
    expect(band.map((d) => d.text).join('')).toBe('REI DA RODADA')
    expect(band.every((d) => d.color === LIME)).toBe(true)
  })

  it('não desenha o título para quem não lidera', () => {
    const { ctx, draws } = recordingContext()
    drawRoundShareCard(ctx, build())

    const band = draws.filter((d) => d.y > 158 + 40 && d.y < 280 - 34)
    expect(band.map((d) => d.text).join('')).not.toContain('REI DA RODADA')
  })

  it('desenha rei, lanterna e cravadas na zoação', () => {
    const { ctx, draws } = recordingContext()
    drawRoundShareCard(ctx, build())
    const texts = draws.map((d) => d.text)
    expect(texts).toContain('REI DA RODADA')
    expect(texts).toContain('Ana · 12 pontos')
    expect(texts).toContain('LANTERNA')
    expect(texts).toContain('Davi · 1 ponto')
    expect(texts).toContain('CRAVARAM O PLACAR')
    expect(texts).toContain('Você, Ana e Bruno')
  })

  it('desenha o estado vazio quando ninguém cravou', () => {
    const { ctx, draws } = recordingContext()
    drawRoundShareCard(
      ctx,
      build({
        standings: [
          standing('Ana Souza', 5, 1, false, 0),
          standing('Bruno Lima', 1, 2, true, 0),
        ],
        self: { points: 1, exact: 0, correct: 1, missed: 0, position: 2 },
      }),
    )
    expect(draws.map((d) => d.text)).toContain('Ninguém cravou o placar')
    expect(draws.find((d) => d.text === 'CRAVARAM O PLACAR')?.color).toBe(ASH)
  })

  it('desenha em 1080×1350 e escreve os pontos, sem e-mail', () => {
    const { ctx, draws } = recordingContext()
    drawRoundShareCard(ctx, build({ postponed: 1 }))
    const texts = draws.map((d) => d.text)
    expect(SHARE_CARD_WIDTH).toBe(1080)
    expect(SHARE_CARD_HEIGHT).toBe(1350)
    expect(texts).toContain('4')
    expect(texts).toContain('1 jogo adiado ainda vale pontos')
    expect(texts.join('')).not.toContain('@')
  })
})

describe('grupo que não pontua placar exato', () => {
  const winnerOnly = {
    pointsExact: 0,
    standings: [standing('Ana Souza', 2, 1, false, 0), standing('Bruno Lima', 1, 2, true, 0)],
    self: { points: 1, exact: 0, correct: 1, missed: 0, position: 2 },
  }

  it('não fala de cravada no cartão nem no texto', () => {
    const data = build(winnerOnly)
    expect(data).toMatchObject({ exactLine: null, nobodyExact: false })
    expect(roundShareText(data)).not.toMatch(/cravou/i)
    const { ctx, draws } = recordingContext()
    drawRoundShareCard(ctx, data)
    expect(draws.map((d) => d.text).join(' ')).not.toMatch(/crav/i)
  })

  it('o estado vazio segue o dado, não a frase', () => {
    const data = { ...build(winnerOnly), exactLine: 'Outro texto', nobodyExact: true }
    const { ctx, draws } = recordingContext()
    drawRoundShareCard(ctx, data)
    expect(draws.find((d) => d.text === 'CRAVARAM O PLACAR')?.color).toBe(ASH)
    expect(roundShareText(data)).toContain('Ninguém cravou o placar.')
  })
})

describe('jogo em dobro cravado', () => {
  const doubled: DoubledExact = {
    match: makeMatch({
      id: 'm1',
      status: 'finished',
      home_score: 2,
      away_score: 1,
      home_team_short_name: 'FLA',
      away_team_short_name: 'PAL',
    }),
    points: 6,
  }

  it('leva o jogo e os pontos para o cartão e o texto', () => {
    const data = build({ doubled })
    expect(data.doubledExactLine).toBe('FLA 2 x 1 PAL · 6 pontos')
    expect(roundShareText(data)).toContain('Cravei o jogo em dobro.')
  })

  it('sem dobro cravado, nada muda no cartão nem no texto', () => {
    for (const data of [build(), build({ doubled: null })]) {
      expect(data.doubledExactLine).toBeNull()
      expect(roundShareText(data)).not.toContain('dobro')
      const { ctx, draws } = recordingContext()
      drawRoundShareCard(ctx, data)
      expect(draws.map((d) => d.text).join(' ')).not.toContain('DOBRO')
    }
  })

  it('desenha o bloco em lime antes das cravadas, acima do rodapé mesmo com a sequência', () => {
    const { ctx, draws } = recordingContext()
    drawRoundShareCard(ctx, build({ doubled, streak: 5, postponed: 1 }))
    const label = draws.find((d) => d.text === 'JOGO EM DOBRO CRAVADO')
    const value = draws.find((d) => d.text === 'FLA 2 x 1 PAL · 6 pontos')
    const exact = draws.find((d) => d.text === 'CRAVARAM O PLACAR')
    const exactValue = draws.find((d) => d.text === 'Você, Ana e Bruno')
    const footer = draws.find((d) => d.text === '1 jogo adiado ainda vale pontos')
    expect(label?.color).toBe(LIME)
    expect(value).toBeDefined()
    expect(label!.y).toBeLessThan(exact!.y)
    expect(exactValue!.y).toBeLessThan(footer!.y - 30)
  })
})

function loggingContext() {
  const log: string[] = []
  const state: Record<string, unknown> = {}
  const ctx = new Proxy(state, {
    get: (target, prop: string) => {
      if (prop in target) return target[prop]
      return (...args: unknown[]) => {
        log.push(`${prop}(${args.map((a) => JSON.stringify(a)).join(', ')})`)
        return prop === 'measureText' ? { width: String(args[0]).length * 20 } : undefined
      }
    },
    set: (target, prop: string, value) => {
      target[prop] = value
      log.push(`${prop} = ${JSON.stringify(value)}`)
      return true
    },
  }) as unknown as CanvasRenderingContext2D
  return { ctx, log }
}

const onePointStandings = [
  standing('Maximiliano-Bartolomeu-de-Albuquerque Neto', 3, 1),
  standing('Bruno Lima', 1, 2, true),
]

describe('drawRoundShareCard: sequência completa no canvas', () => {
  it.each([
    ['líder sem sequência', build(leaderInput)],
    ['quatro linhas, sequência e aviso', build({ streak: 5, postponed: 1 })],
    [
      'sequência no mínimo, um ponto, nome truncado',
      build({
        streak: 3,
        standings: onePointStandings,
        self: { points: 1, exact: 0, correct: 1, missed: 0, position: 2 },
      }),
    ],
    ['sequência abaixo do mínimo', build({ streak: 2 })],
    [
      'mais de quatro linhas no dado',
      {
        ...build(),
        standings: [1, 2, 3, 4, 5].map((n) => ({
          position: n,
          display: `Membro ${n}`,
          points: 10 - n,
          isYou: n === 5,
        })),
      },
    ],
  ])('%s', (_name, data) => {
    const { ctx, log } = loggingContext()
    drawRoundShareCard(ctx, data)
    expect(log).toMatchSnapshot()
  })
})
