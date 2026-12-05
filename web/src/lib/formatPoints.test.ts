import { describe, expect, it } from 'vitest'
import { formatPoints } from './formatPoints'
import { pointsLabel } from './roundSummary'

describe('formatPoints', () => {
  it('separa o milhar como no pt-BR', () => {
    expect(formatPoints(3800)).toBe('3.800')
    expect(formatPoints(1234567)).toBe('1.234.567')
    expect(formatPoints(42)).toBe('42')
    expect(formatPoints(-1200)).toBe('-1.200')
  })

  it('vale também no rótulo por extenso', () => {
    expect(pointsLabel(3800)).toBe('3.800 pontos')
    expect(pointsLabel(1)).toBe('1 ponto')
  })
})
