import { describe, expect, it } from 'vitest'
import { GENERAL_RANKING, LEAGUE } from './standings'
import { standingsZoneAt, standingsZones } from './standingsZones'

describe('zonas da classificação', () => {
  it.each(['BSA', '2013'])('marca as posições da Série A com o código %s', (code) => {
    const zones = standingsZones('league', code, LEAGUE)
    const positions = Array.from({ length: 20 }, (_, i) => standingsZoneAt(zones, i + 1)?.label)

    expect(positions).toEqual([
      'Título',
      ...Array(5).fill('G6'),
      ...Array(10).fill(undefined),
      ...Array(4).fill('Z4'),
    ])
    expect(standingsZoneAt(zones, 0)).toBeUndefined()
    expect(standingsZoneAt(zones, 21)).toBeUndefined()
  })

  it('omite zonas em liga sem regra ou sem código', () => {
    expect(standingsZones('league', 'bra.2', LEAGUE)).toEqual([])
    expect(standingsZones('league', null, LEAGUE)).toEqual([])
  })

  it('omite zonas em copa, fase de grupos e ranking geral', () => {
    expect(standingsZones('cup', 'BSA', LEAGUE)).toEqual([])
    expect(standingsZones('league', 'BSA', 'A')).toEqual([])
    expect(standingsZones('league', 'BSA', GENERAL_RANKING)).toEqual([])
  })
})
