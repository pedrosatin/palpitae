import { afterEach, describe, expect, it, vi } from 'vitest'
import type { GroupWithStats } from '../../components/GroupCard'
import { BANNER, cardsThatFit, painelMemory, painelShapeFrom } from './painelShape'

const group = (fields: Partial<GroupWithStats>): GroupWithStats => ({
  id: 'id-secreto',
  name: 'Nome secreto',
  is_admin: false,
  competition_id: 'c',
  competition_name: 'Campeonato',
  created_at: '2026-01-01T00:00:00Z',
  member_count: 2,
  user_position: 1,
  user_points: 0,
  pending_predictions: 0,
  ...fields,
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('painelShape', () => {
  it('sem memória, mostra um grupo com pendência e nenhuma faixa', () => {
    const shape = painelShapeFrom({}, 10)
    expect(shape.active).toHaveLength(1)
    expect(shape.pending).toBe(1)
    expect(shape.finished).toHaveLength(0)
    expect(shape.banner).toBe(BANNER.none)
  })

  it('lembra o painel vazio sem cartões', () => {
    const shape = painelShapeFrom({ active: 0, finished: 0 }, 10)
    expect(shape.active).toHaveLength(0)
    expect(shape.finished).toHaveLength(0)
  })

  it('limita os cartões ao que cabe na tela', () => {
    expect(cardsThatFit(844)).toBe(13)
    const shape = painelShapeFrom({ active: 999, finished: 999, invites: 999 }, 3)
    expect([shape.active.length, shape.finished.length, shape.invites.length]).toEqual([3, 3, 3])
  })

  it('guarda só números, sem nome nem id', () => {
    const memory = painelMemory(
      [group({ pending_predictions: 4 }), group({ competition_status: 'finished' })],
      1,
      { root: document.createElement('div'), cap: 10, previous: {} },
    )
    expect(memory).toMatchObject({
      active: 1,
      finished: 1,
      pending: 1,
      invites: 1,
      banner: BANNER.pending,
    })
    expect(Object.values(memory).every((value) => typeof value !== 'string')).toBe(true)
    expect(JSON.stringify(memory)).not.toMatch(/secreto|Campeonato/)
  })

  it('conta as linhas de texto de cada cartão', () => {
    const root = document.createElement('div')
    root.innerHTML =
      '<section aria-labelledby="dashboard-groups-title"><ul><li><h3></h3><p></p><p></p></li></ul></section>'
    vi.spyOn(window, 'getComputedStyle').mockReturnValue({
      lineHeight: '20px',
    } as CSSStyleDeclaration)
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({
      height: 40,
    } as DOMRect)
    const memory = painelMemory([group({})], 0, { root, cap: 10, previous: {} })
    expect(memory).toMatchObject({ active0: 2, active0status: 2 })
    expect(painelShapeFrom(memory, 10).active).toEqual([{ summary: 2, status: 2 }])
  })

  it('esquece a segunda linha que o cartão visível perdeu e a preserva no recolhido', () => {
    const root = document.createElement('div')
    root.innerHTML =
      '<section aria-labelledby="dashboard-groups-title"><ul><li><h3></h3><p></p></li></ul></section>'
    vi.spyOn(window, 'getComputedStyle').mockReturnValue({
      lineHeight: '20px',
    } as CSSStyleDeclaration)
    const box = vi.spyOn(Element.prototype, 'getBoundingClientRect')
    const previous = { active0: 2, active0status: 1 }
    const memory = () => painelMemory([group({})], 0, { root, cap: 10, previous })
    box.mockReturnValue({ height: 20 } as DOMRect)
    expect(memory()).toMatchObject({ active0: 1, active0status: 0 })
    box.mockReturnValue({ height: 0 } as DOMRect)
    expect(memory()).toMatchObject(previous)
  })

  it('guarda Compartilhar e linhas do convite por posição', () => {
    const root = document.createElement('div')
    root.innerHTML =
      '<section aria-label="Grupos encerrados"><ul><li></li><li><button></button></li></ul></section>'
    const finished = group({ competition_status: 'finished' })
    const memory = painelMemory([finished, finished], 1, { root, cap: 10, previous: {} })
    const shape = painelShapeFrom(memory, 10)
    expect(shape.finished.map((card) => card.share)).toEqual([false, true])
    expect(shape.invites).toEqual([{ name: 1, meta: 1 }])
  })
})
