import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  clearVisitShapes,
  readVisitShape,
  resumeVisitShapes,
  stopVisitShapesEndedElsewhere,
  writeVisitShape,
} from './visitShape'

const KEY = 'palpitae:forma-da-visita:painel'

afterEach(() => {
  vi.restoreAllMocks()
  localStorage.clear()
})

describe('forma da última visita', () => {
  it('guarda e devolve contagens e booleanos', () => {
    writeVisitShape('painel', { active: 2, finished: 0, deadline: true })
    expect(readVisitShape('painel')).toEqual({ active: 2, finished: 0, deadline: true })
  })

  it('não grava texto, número negativo nem fracionário', () => {
    writeVisitShape('painel', { name: 'Rafa', low: -1, half: 0.5, active: 1 } as never)
    expect(localStorage.getItem(KEY)).toBe('{"active":1}')
  })

  it.each(['{', 'null', '[1]', '"texto"', '{"name":"Rafa"}'])('ignora o dado %s', (raw) => {
    localStorage.setItem(KEY, raw)
    expect(readVisitShape('painel')).toEqual({})
  })

  it('descarta contagem acima do teto', () => {
    localStorage.setItem(KEY, '{"active":1000000000,"finished":999}')
    expect(readVisitShape('painel')).toEqual({ finished: 999 })
  })

  it('segue sem storage', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('bloqueado')
    })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('bloqueado')
    })
    expect(() => writeVisitShape('painel', { active: 1 })).not.toThrow()
    expect(readVisitShape('painel')).toEqual({})
  })

  it('apaga só a forma no logout', () => {
    writeVisitShape('painel', { active: 1 })
    localStorage.setItem('outra', '1')
    clearVisitShapes()
    expect(readVisitShape('painel')).toEqual({})
    expect(Object.keys(localStorage)).toEqual(['outra'])
  })

  it('não regrava depois que outra aba encerra a sessão, até uma nova sessão aqui', () => {
    stopVisitShapesEndedElsewhere()
    window.dispatchEvent(new StorageEvent('storage', { key: KEY, newValue: '{"active":2}' }))
    writeVisitShape('painel', { active: 1 })
    expect(readVisitShape('painel')).toEqual({ active: 1 })

    clearVisitShapes()
    window.dispatchEvent(new StorageEvent('storage', { key: 'palpitae:sessao-encerrada' }))
    writeVisitShape('painel', { active: 1 })
    expect(readVisitShape('painel')).toEqual({})

    resumeVisitShapes()
    writeVisitShape('painel', { active: 3 })
    expect(readVisitShape('painel')).toEqual({ active: 3 })
  })
})
