import { describe, expect, it } from 'vitest'
import {
  defaultTurnoId,
  formatMonthLabel,
  parsePeriodStandings,
  periodScopeText,
} from './periodStandings'

const body = {
  turno: { cut_round: 19, last_round: 38 },
  months: ['2026-11', '2026-10'],
  standings: {
    'turno-1': [{ user_id: 'u1', points: 4, exact_hits: 1 }],
    'turno-2': [{ user_id: 'u2', points: 6, exact_hits: 2 }],
    '2026-11': [{ user_id: 'u1', points: 10, exact_hits: 2 }],
    '2026-10': [{ user_id: 'u2', points: 2, exact_hits: 0 }],
  },
}

describe('parsePeriodStandings', () => {
  it('lê turno, meses e linhas de cada recorte', () => {
    expect(parsePeriodStandings(body)).toEqual({
      turno: { cut_round: 19, last_round: 38 },
      months: ['2026-11', '2026-10'],
      standings: {
        'turno-1': [{ user_id: 'u1', points: 4, exact_hits: 1 }],
        'turno-2': [{ user_id: 'u2', points: 6, exact_hits: 2 }],
        '2026-11': [{ user_id: 'u1', points: 10, exact_hits: 2 }],
        '2026-10': [{ user_id: 'u2', points: 2, exact_hits: 0 }],
      },
    })
  })

  it('aceita turno nulo e nenhum mês', () => {
    expect(parsePeriodStandings({ turno: null, months: [], standings: {} })).toEqual({
      turno: null,
      months: [],
      standings: {},
    })
  })

  it.each([
    ['sem corpo', null],
    ['turno sem números', { ...body, turno: { cut_round: '19' } }],
    ['turno com corte maior que o fim', { ...body, turno: { cut_round: 40, last_round: 38 } }],
    ['mês fora do formato', { ...body, months: ['novembro'] }],
    ['standings sem lista', { ...body, standings: { 'turno-1': { points: 1 } } }],
    ['linha sem pontos', { ...body, standings: { 'turno-1': [{ user_id: 'u1' }] } }],
    ['período desconhecido', { ...body, standings: { semana: [] } }],
  ])('recusa %s', (_name, bad) => {
    expect(parsePeriodStandings(bad)).toBeNull()
  })
})

describe('formatMonthLabel', () => {
  it('escreve o mês por extenso com inicial maiúscula', () => {
    expect(formatMonthLabel('2026-11')).toBe('Novembro de 2026')
    expect(formatMonthLabel('2027-01')).toBe('Janeiro de 2027')
  })

  it('devolve a chave crua quando o mês não é data', () => {
    expect(formatMonthLabel('não-mês')).toBe('não-mês')
  })
})

describe('periodScopeText', () => {
  it('descreve as rodadas de cada turno pelo corte da resposta', () => {
    const turno = { cut_round: 19, last_round: 38 }
    expect(periodScopeText('turno-1', turno)).toBe('Pontos das rodadas 1 a 19.')
    expect(periodScopeText('turno-2', turno)).toBe('Pontos das rodadas 20 a 38.')
  })

  it('lida com calendário ímpar e com rótulos que não são turno', () => {
    expect(periodScopeText('turno-2', { cut_round: 10, last_round: 19 })).toBe(
      'Pontos das rodadas 11 a 19.',
    )
    expect(periodScopeText('temporada', { cut_round: 19, last_round: 38 })).toBeNull()
    expect(periodScopeText('turno-1', null)).toBeNull()
  })
})

describe('defaultTurnoId', () => {
  it('abre no 2º turno quando ele já tem ponto', () => {
    const standings = {
      'turno-1': [{ user_id: 'u1', points: 4, exact_hits: 1 }],
      'turno-2': [{ user_id: 'u2', points: 6, exact_hits: 2 }],
    }
    expect(defaultTurnoId(standings)).toBe('turno-2')
  })

  it('abre no 1º turno quando o 2º está zerado ou ausente', () => {
    expect(
      defaultTurnoId({
        'turno-1': [{ user_id: 'u1', points: 4, exact_hits: 1 }],
        'turno-2': [{ user_id: 'u2', points: 0, exact_hits: 0 }],
      }),
    ).toBe('turno-1')
    expect(defaultTurnoId({ 'turno-1': [] })).toBe('turno-1')
  })
})
