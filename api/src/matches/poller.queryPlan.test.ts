import { describe, expect, it } from 'vitest'
import { createSqliteD1 } from '../testing/sqliteD1'
import { POLLER_ROWS_SQL } from './poller'

describe('plano da consulta do poller', () => {
  it('lê os jogos pela janela de start_time', () => {
    const { sqlite } = createSqliteD1()
    const steps = sqlite
      .prepare(`EXPLAIN QUERY PLAN ${POLLER_ROWS_SQL}`)
      .all('x', 'x', 'x', 'x', 'x')
      .map((row) => String(row.detail))
    sqlite.close()

    expect(steps.some((step) => /SEARCH m USING INDEX idx_matches_start_time/.test(step))).toBe(true)
  })
})
