import { describe, expect, it } from 'vitest'
import type { PeriodStandingRow } from './periodStandings'
import {
  MAX_PERIOD_ROWS,
  buildPeriodShareCardData,
  drawPeriodShareCard,
  periodRowHeight,
  periodShareFileName,
  periodShareText,
  sharePeriodOf,
} from './periodShareCard'

const members = [
  { user_id: 'u1', display_name: 'Marina Souza' },
  { user_id: 'u2', display_name: 'Rafael Lima' },
  { user_id: 'u3', display_name: 'bi***@gmail.com' },
  { user_id: 'me', display_name: 'Pedro Satin' },
]

function row(user_id: string, points: number, exact_hits = 0): PeriodStandingRow {
  return { user_id, points, exact_hits }
}

function build(
  standings: PeriodStandingRow[],
  overrides: Partial<Parameters<typeof buildPeriodShareCardData>[0]> = {},
) {
  return buildPeriodShareCardData({
    groupName: 'Os Craques',
    period: '2026-11',
    turno: null,
    standings,
    members,
    currentUserId: 'me',
    origin: 'https://palpitae.com.br',
    groupLink: 'https://palpitae.com.br/grupo/abc',
    ...overrides,
  })
}

function recordingContext() {
  const texts: string[] = []
  const state: Record<string, unknown> = {
    measureText: (t: string) => ({ width: t.length * 10 }),
    fillText: (text: string) => texts.push(text),
  }
  const ctx = new Proxy(state, {
    get: (target, prop: string) => target[prop] ?? (() => undefined),
    set: (target, prop: string, value) => {
      target[prop] = value
      return true
    },
  }) as unknown as CanvasRenderingContext2D
  return { ctx, texts }
}

describe('buildPeriodShareCardData', () => {
  it('monta título do mês, posições, primeiro nome e mascara e-mail', () => {
    const data = build([row('u1', 18, 3), row('me', 12, 1), row('u3', 9), row('u2', 4)])!
    expect(data.title).toBe('RANKING DE NOVEMBRO')
    expect(data.subtitle).toBe('Jogos de novembro de 2026')
    expect(data.rows).toEqual([
      { position: 1, display: 'Marina', points: 18, exact: 3, isYou: false },
      { position: 2, display: 'Você', points: 12, exact: 1, isYou: true },
      { position: 3, display: 'Palpiteiro', points: 9, exact: 0, isYou: false },
      { position: 4, display: 'Rafael', points: 4, exact: 0, isYou: false },
    ])
    expect(data.total).toBe(4)
    expect(data.self?.position).toBe(2)
    expect(JSON.stringify(data)).not.toContain('@')
  })

  it('usa o turno com as rodadas do corte', () => {
    const turno = { cut_round: 19, last_round: 38 }
    const first = build([row('u1', 30)], { period: 'turno-1', turno })!
    expect(first.title).toBe('RANKING DO 1º TURNO')
    expect(first.subtitle).toBe('Rodadas 1 a 19')
    const second = build([row('u1', 30)], { period: 'turno-2', turno })!
    expect(second.title).toBe('RANKING DO 2º TURNO')
    expect(second.subtitle).toBe('Rodadas 20 a 38')
  })

  it('recorte zerado ou vazio não tem card', () => {
    expect(build([])).toBeNull()
    expect(build([row('u1', 0), row('me', 0)])).toBeNull()
  })

  it('ignora quem não é mais membro e renumera', () => {
    const data = build([row('gone', 40), row('u1', 10)])!
    expect(data.rows).toEqual([
      { position: 1, display: 'Marina', points: 10, exact: 0, isYou: false },
    ])
  })

  it('corta em 10 linhas e anexa a linha Você de quem ficou de fora', () => {
    const many = Array.from({ length: 14 }, (_, i) => ({
      user_id: `m${i}`,
      display_name: `Membro${i} Sobrenome`,
    }))
    const standings = [...many.map((m, i) => row(m.user_id, 50 - i)), row('me', 1)]
    const data = build(standings, { members: [...many, members[3]] })!
    expect(data.rows).toHaveLength(MAX_PERIOD_ROWS + 1)
    expect(data.rows.at(-1)).toEqual({
      position: 15,
      display: 'Você',
      points: 1,
      exact: 0,
      isYou: true,
    })
    expect(data.gapBeforeLast).toBe(true)
  })
})

describe('texto, arquivo e evento', () => {
  it('texto leva posição e link do grupo', () => {
    const data = build([row('u1', 18), row('me', 12)])!
    expect(periodShareText(data)).toBe(
      'Ranking de novembro no bolão "Os Craques" no Palpitae. Fiquei em 2º de 2 com 12 pontos. Entra com a gente: https://palpitae.com.br/grupo/abc',
    )
  })

  it('líder do turno e sem link cai no domínio', () => {
    const data = build([row('me', 30), row('u1', 18)], {
      period: 'turno-1',
      turno: { cut_round: 19, last_round: 38 },
      groupLink: null,
    })!
    expect(periodShareText(data)).toBe(
      'Ranking do 1º turno no bolão "Os Craques" no Palpitae. Tô na frente com 30 pontos. palpitae.com.br',
    )
  })

  it('nome do arquivo segue palpitae-*.png', () => {
    expect(periodShareFileName(build([row('u1', 1)])!)).toBe('palpitae-ranking-novembro-2026.png')
    expect(
      periodShareFileName(
        build([row('u1', 1)], { period: 'turno-2', turno: { cut_round: 19, last_round: 38 } })!,
      ),
    ).toBe('palpitae-ranking-2-turno.png')
  })

  it('período do evento não leva o ano', () => {
    expect(sharePeriodOf('2026-11')).toBe('mes')
    expect(sharePeriodOf('turno-1')).toBe('turno-1')
    expect(sharePeriodOf('turno-2')).toBe('turno-2')
  })
})

describe('drawPeriodShareCard', () => {
  it('desenha grupo, título, cabeçalho, linhas e o link do grupo', () => {
    const { ctx, texts } = recordingContext()
    drawPeriodShareCard(ctx, build([row('u1', 18, 3), row('me', 12.5, 1)])!)
    expect(texts).toEqual(
      expect.arrayContaining([
        'Os Craques',
        'RANKING DE NOVEMBRO',
        'Jogos de novembro de 2026',
        'PTS',
        'EXATOS',
        '1º',
        'Marina',
        '18',
        '3',
        '2º',
        'Você',
        'palpitae.com.br/grupo/abc',
      ]),
    )
    expect(texts.join(' ')).not.toContain('Souza')
  })

  it('altura da linha encolhe para caber 11 linhas', () => {
    expect(periodRowHeight(4)).toBe(96)
    expect(periodRowHeight(11) * 11).toBeLessThanOrEqual(1150 - 372)
  })
})
