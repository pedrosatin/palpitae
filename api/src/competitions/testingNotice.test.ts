import { describe, expect, it } from 'vitest'
import { parsePromoteBody, toTestingNoticeFlag } from './testingNotice'

describe('testingNotice contract', () => {
  it('aceita corpo vazio ou JSON válido e rejeita corpo inválido', () => {
    expect(parsePromoteBody('', undefined)).toEqual({ ok: true, earlyTesting: false })
    expect(parsePromoteBody('   ', 'text/plain')).toEqual({ ok: true, earlyTesting: false })
    expect(parsePromoteBody('{}', 'application/json')).toEqual({ ok: true, earlyTesting: false })
    expect(parsePromoteBody('{"early_testing":false}', 'application/json')).toEqual({
      ok: true,
      earlyTesting: false,
    })
    expect(parsePromoteBody('{"early_testing":true}', 'application/json; charset=utf-8')).toEqual({
      ok: true,
      earlyTesting: true,
    })

    expect(parsePromoteBody('{"early_testing":', 'application/json').ok).toBe(false)
    expect(parsePromoteBody('{"early_testing":"true"}', 'application/json').ok).toBe(false)
    expect(parsePromoteBody('{"early_testing":1}', 'application/json').ok).toBe(false)
    expect(parsePromoteBody('[]', 'application/json').ok).toBe(false)
    expect(parsePromoteBody('"2027-01-06"', 'application/json').ok).toBe(false)
    expect(parsePromoteBody('{"early_testing":true}', 'text/plain').ok).toBe(false)
    expect(parsePromoteBody('early_testing=true', undefined).ok).toBe(false)
  })

  it('converte o marcador persistido para boolean sem derivar de data', () => {
    expect(toTestingNoticeFlag(1)).toBe(true)
    expect(toTestingNoticeFlag(0)).toBe(false)
    expect(toTestingNoticeFlag(true)).toBe(true)
    expect(toTestingNoticeFlag(false)).toBe(false)
    expect(toTestingNoticeFlag(null)).toBe(false)
  })

  it('fixtures cobrem antecipada, validada e estreante', () => {
    const early = { id: 'copa-2027', visibility: 'public', testing_notice: 1 }
    const validated = { id: 'bsa-2026', visibility: 'public', testing_notice: 0 }
    const debutant = { id: 'paulista-2027', visibility: 'pilot', testing_notice: 0 }

    expect(toTestingNoticeFlag(early.testing_notice)).toBe(true)
    expect(toTestingNoticeFlag(validated.testing_notice)).toBe(false)
    expect(toTestingNoticeFlag(debutant.testing_notice)).toBe(false)
  })
})
