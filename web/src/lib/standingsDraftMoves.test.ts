import { describe, expect, it } from 'vitest'
import { type TeamStanding, LEAGUE } from './standings'
import { draftMoveSummary, draftPositionMoves, draftRowKey } from './standingsDraftMoves'

function table(ids: number[], group = LEAGUE) {
  const rows = ids.map(
    (id): TeamStanding => ({
      team_id: String(id),
      team_name: `Time ${id}`,
      team_short_name: `T${id}`,
      team_logo: '',
      form: [],
      p: 0,
      j: 0,
      v: 0,
      e: 0,
      d: 0,
      gf: 0,
      ga: 0,
      sg: 0,
    }),
  )
  return new Map([[group, rows]])
}

describe('mudanças do último ajuste na tabela', () => {
  it('prioriza zonas, depois a distância, e resume os demais times com +N', () => {
    const before = table([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20])
    const after = table([2, 1, 3, 4, 5, 7, 6, 15, 9, 10, 11, 12, 13, 14, 8, 17, 16, 18, 19, 20])
    const moves = draftPositionMoves(before, after, 'league', 'BSA')

    expect(moves.map(({ name, delta, zone }) => [name, delta, zone])).toEqual([
      ['Time 2', 1, 'assume a liderança'],
      ['Time 1', -1, 'perde a liderança'],
      ['Time 7', 1, 'entra no G6'],
      ['Time 6', -1, 'sai do G6'],
      ['Time 17', 1, 'sai do Z4'],
      ['Time 16', -1, 'entra no Z4'],
      ['Time 15', 7, ''],
      ['Time 8', -7, ''],
    ])
    expect(draftMoveSummary(moves)).toEqual({
      visible: moves.slice(0, 3),
      overflow: '+5',
      overflowLabel: 'mais 5 times',
    })
    expect(draftMoveSummary(moves.slice(0, 4))).toEqual({
      visible: moves.slice(0, 3),
      overflow: '+1',
      overflowLabel: 'mais 1 time',
    })
    expect(draftMoveSummary(moves, 1)).toEqual({
      visible: moves.slice(0, 1),
      overflow: '+7',
      overflowLabel: 'mais 7 times',
    })
    expect(draftPositionMoves(after, after, 'league', 'BSA')).toEqual([])
    expect(draftMoveSummary(moves.slice(0, 2))).toEqual({
      visible: moves.slice(0, 2),
      overflow: '',
      overflowLabel: '',
    })
  })

  it('compara cada grupo separadamente e omite as zonas quando não estão cadastradas', () => {
    const before = new Map([...table([1, 2], 'A'), ...table([1, 3], 'B')])
    const after = new Map([...table([2, 1], 'A'), ...table([1, 4, 3], 'B')])
    const moves = draftPositionMoves(before, after, 'cup', 'BSA')

    expect(moves.map(({ row, delta, zone }) => [row, delta, zone])).toEqual([
      [draftRowKey('A', '2'), 1, ''],
      [draftRowKey('A', '1'), -1, ''],
      [draftRowKey('B', '3'), -1, ''],
    ])
    expect(draftPositionMoves(table([1, 2]), table([2, 1]), 'league', 'other')[0].zone).toBe('')
  })
})
