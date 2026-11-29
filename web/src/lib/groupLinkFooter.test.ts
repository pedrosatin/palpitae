import { describe, expect, it } from 'vitest'
import {
  drawGroupLinkFooter,
  GROUP_LINK_FOOTER_MAX_WIDTH,
  layoutFooterLink,
  splitFooterLink,
} from './groupLinkFooter'
import { buildMilestoneShareCardData, drawMilestoneShareCard } from './milestoneShareCard'
import { ASH, FONT, LIME, SHARE_CARD_HEIGHT, SHARE_CARD_WIDTH } from './shareCardParts'
import {
  buildUnlikelyExactShareCardData,
  drawUnlikelyExactShareCard,
} from './unlikelyExactShareCard'

const PUBLIC_GROUP_LINK = 'https://palpitae.com.br/grupo/abcdef0123456789abcdef0123456789'
const PUBLIC_GROUP_LABEL = 'palpitae.com.br/grupo/abcdef0123456789abcdef0123456789'
const SHORT_GROUP_LINK = 'https://palpitae.com.br/convite/AAAA-BBBB'
const ORIGIN = 'https://palpitae.com.br'

function proportionalWidth(text: string, fontSize: number): number {
  return text.length * fontSize * 0.62
}

interface Draw {
  text: string
  x: number
  y: number
  font: unknown
  fillStyle: unknown
  textAlign: unknown
  textBaseline: unknown
}

function recordingContext() {
  const draws: Draw[] = []
  let fontSize = 36
  const state: Record<string, unknown> = {
    measureText: (t: string) => ({ width: proportionalWidth(t, fontSize) }),
    fillText: (text: string, x: number, y: number) =>
      draws.push({
        text,
        x,
        y,
        font: state.font,
        fillStyle: state.fillStyle,
        textAlign: state.textAlign,
        textBaseline: state.textBaseline,
      }),
  }
  const ctx = new Proxy(state, {
    get: (target, prop: string) => target[prop] ?? (() => undefined),
    set: (target, prop: string, value) => {
      if (prop === 'font') {
        const match = /(\d+)px/.exec(String(value))
        if (match) fontSize = Number(match[1])
      }
      target[prop] = value
      return true
    },
  }) as unknown as CanvasRenderingContext2D
  return { ctx, draws }
}

function footerDraw(text: string, y: number, font: string, fillStyle: string): Draw {
  return {
    text,
    x: SHARE_CARD_WIDTH / 2,
    y,
    font,
    fillStyle,
    textAlign: 'center',
    textBaseline: 'alphabetic',
  }
}

const TAGLINE = footerDraw(
  'traga a galera pro bolão',
  SHARE_CARD_HEIGHT - 120,
  `500 30px ${FONT}`,
  ASH,
)

const CASES: Array<{ name: string; groupLink: string | null; expected: Draw[] }> = [
  {
    name: 'sem link, o domínio numa linha',
    groupLink: null,
    expected: [
      TAGLINE,
      footerDraw('palpitae.com.br', SHARE_CARD_HEIGHT - 55, `700 36px ${FONT}`, LIME),
    ],
  },
  {
    name: 'link curto numa linha',
    groupLink: SHORT_GROUP_LINK,
    expected: [
      TAGLINE,
      footerDraw(
        'palpitae.com.br/convite/AAAA-BBBB',
        SHARE_CARD_HEIGHT - 55,
        `700 36px ${FONT}`,
        LIME,
      ),
    ],
  },
  {
    name: 'link público longo em duas linhas',
    groupLink: PUBLIC_GROUP_LINK,
    expected: [
      TAGLINE,
      footerDraw('palpitae.com.br/grupo/', SHARE_CARD_HEIGHT - 78, `700 36px ${FONT}`, LIME),
      footerDraw(
        'abcdef0123456789abcdef0123456789',
        SHARE_CARD_HEIGHT - 42,
        `700 36px ${FONT}`,
        LIME,
      ),
    ],
  },
]

describe('drawGroupLinkFooter', () => {
  it.each(CASES)('$name', ({ groupLink, expected }) => {
    const { ctx, draws } = recordingContext()
    drawGroupLinkFooter(ctx, { groupLink, domain: 'palpitae.com.br' })
    expect(draws).toEqual(expected)
  })

  it.each(CASES)(
    'o cartão de marco termina com o mesmo rodapé ($name)',
    ({ groupLink, expected }) => {
      const { ctx, draws } = recordingContext()
      const data = buildMilestoneShareCardData({
        groupName: 'Realidade do BR',
        crossed: [5, 15],
        exactHits: 16,
        origin: ORIGIN,
        groupLink,
      })!
      drawMilestoneShareCard(ctx, data)
      expect(draws.slice(-expected.length)).toEqual(expected)
    },
  )

  it.each(CASES)(
    'o cartão de placar improvável termina com o mesmo rodapé ($name)',
    ({ groupLink, expected }) => {
      const { ctx, draws } = recordingContext()
      const data = buildUnlikelyExactShareCardData({
        groupName: 'Realidade do BR',
        hasUnlikelyExact: true,
        origin: ORIGIN,
        groupLink,
      })!
      drawUnlikelyExactShareCard(ctx, data)
      expect(draws.slice(-expected.length)).toEqual(expected)
    },
  )
})

describe('layoutFooterLink', () => {
  it('parte o link público em duas linhas que cabem na largura útil', () => {
    expect(proportionalWidth(PUBLIC_GROUP_LABEL, 36)).toBeGreaterThan(GROUP_LINK_FOOTER_MAX_WIDTH)

    const layout = layoutFooterLink(proportionalWidth, PUBLIC_GROUP_LABEL)
    expect(layout.lines.length).toBe(2)
    expect(layout.lines.join('')).toBe(PUBLIC_GROUP_LABEL)
    for (const line of layout.lines) {
      expect(proportionalWidth(line, layout.fontSize)).toBeLessThanOrEqual(
        GROUP_LINK_FOOTER_MAX_WIDTH,
      )
    }
    expect(layout.fontSize).toBeGreaterThanOrEqual(22)
    expect(layout.fontSize).toBeLessThanOrEqual(36)
  })

  it('mantém uma linha quando o texto já cabe', () => {
    const layout = layoutFooterLink(proportionalWidth, 'palpitae.com.br')
    expect(layout).toEqual({ fontSize: 36, lines: ['palpitae.com.br'] })
  })

  it('prefere quebrar depois de uma barra', () => {
    expect(splitFooterLink(PUBLIC_GROUP_LABEL)).toEqual([
      'palpitae.com.br/grupo/',
      'abcdef0123456789abcdef0123456789',
    ])
  })
})
