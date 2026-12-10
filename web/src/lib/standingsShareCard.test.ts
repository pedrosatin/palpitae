import { afterEach, describe, expect, it, vi } from 'vitest'
import type { TeamStanding } from './standings'
import { renderStandingsShareCard } from './standingsShareCard'

interface Drawn {
  text: string
  x: number
  align: CanvasTextAlign
  y: number
}

const CHAR = 15
const MIN_GAP = 12

function team(index: number): TeamStanding {
  return {
    team_id: `t${index}`,
    team_name: index === 0 ? 'Borussia Mönchengladbach' : `Time ${index}`,
    team_short_name: `T${index}`,
    team_logo: '',
    form: [],
    p: 114 - index,
    j: 38,
    v: 30,
    e: 3,
    d: 5,
    gf: 149,
    ga: 115,
    sg: index === 0 ? -115 : 34,
  }
}

function drawCard(): Drawn[] {
  const drawn: Drawn[] = []
  const ctx = {
    textAlign: 'left' as CanvasTextAlign,
    measureText: (text: string) => ({ width: text.length * CHAR }),
    fillText(text: string, x: number, y: number) {
      drawn.push({ text, x, y, align: this.textAlign })
    },
    fillRect: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    stroke: vi.fn(),
  }
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
    ctx as unknown as CanvasRenderingContext2D,
  )
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((callback) =>
    callback(new Blob()),
  )
  return drawn
}

function bounds({ text, x, align }: Drawn): [number, number] {
  const width = text.length * CHAR
  return align === 'right' ? [x - width, x] : [x, x + width]
}

describe('cartão da tabela simulada', () => {
  afterEach(() => vi.restoreAllMocks())

  it('mantém folga entre o nome e as colunas com 20 times, pontos e SG de 3 dígitos', async () => {
    const drawn = drawCard()
    const teams = Array.from({ length: 20 }, (_, index) => team(index))
    const standings = new Map([['A', teams]])
    await renderStandingsShareCard({
      competitionId: 'cup',
      groupName: 'Bolão',
      roundLabel: 'Rodada 38',
      simulated: 3,
      current: standings,
      standings,
    })

    const rowsY = [...new Set(drawn.filter(({ text }) => text === '30').map(({ y }) => y))]
    expect(rowsY).toHaveLength(20)
    for (const y of rowsY) {
      const cells = drawn
        .filter((item) => item.y === y && item.x >= 130)
        .map(bounds)
        .sort((a, b) => a[0] - b[0])
      expect(cells).toHaveLength(10)
      for (let i = 1; i < cells.length; i++) {
        expect(cells[i][0] - cells[i - 1][1]).toBeGreaterThanOrEqual(MIN_GAP)
      }
    }
    const first = drawn.filter(({ y }) => y === rowsY[0])
    expect(first.map(({ text }) => text)).toContain('-115')
    expect(first.find(({ text }) => text.endsWith('…'))).toBeDefined()
  })
})
