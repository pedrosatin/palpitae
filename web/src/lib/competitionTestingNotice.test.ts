import { describe, expect, it } from 'vitest'
import {
  COMPETITION_TESTING_NOTICE_TEXT,
  showsCompetitionTestingNotice,
} from './competitionTestingNotice'

describe('competitionTestingNotice', () => {
  it('mostra aviso só com marcador estruturado, nunca por data', () => {
    expect(showsCompetitionTestingNotice({ testing_notice: true })).toBe(true)
    expect(showsCompetitionTestingNotice({ competition_testing_notice: true })).toBe(true)
    expect(showsCompetitionTestingNotice({ testing_notice: false })).toBe(false)
    expect(showsCompetitionTestingNotice({ testing_notice: null })).toBe(false)
    expect(showsCompetitionTestingNotice(undefined)).toBe(false)
    expect(COMPETITION_TESTING_NOTICE_TEXT).toMatch(/em teste/i)
  })

  it('fixtures cobrem antecipada, validada e estreante', () => {
    const early = { id: 'copa-2027', testing_notice: true }
    const validated = { id: 'bsa-2026', testing_notice: false }
    const debutant = { id: 'paulista-2027', testing_notice: false }

    expect(showsCompetitionTestingNotice(early)).toBe(true)
    expect(showsCompetitionTestingNotice(validated)).toBe(false)
    expect(showsCompetitionTestingNotice(debutant)).toBe(false)
  })
})
