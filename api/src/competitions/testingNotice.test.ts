import { describe, expect, it } from 'vitest'
import { earlyTestingFromBody, toTestingNoticeFlag } from './testingNotice'

describe('testingNotice contract', () => {
  it('marca antecipada só com early_testing true no corpo', () => {
    expect(earlyTestingFromBody({ early_testing: true })).toBe(true)
    expect(earlyTestingFromBody({ early_testing: false })).toBe(false)
    expect(earlyTestingFromBody({})).toBe(false)
    expect(earlyTestingFromBody(null)).toBe(false)
    expect(earlyTestingFromBody('2027-01-06')).toBe(false)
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
