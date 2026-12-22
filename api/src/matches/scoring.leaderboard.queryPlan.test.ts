import { describe, expect, it } from 'vitest'
import { createSqliteD1 } from '../testing/sqliteD1'
import { leaderboardRebuildStatements } from './scoring'

type PlanRow = { detail: string }

function captureRefreshSql(): string {
  let refreshSql = ''
  leaderboardRebuildStatements(
    {
      prepare(sql: string) {
        if (sql.includes('INSERT INTO leaderboard')) refreshSql = sql
        return { bind() { return this } }
      },
    } as unknown as D1Database,
    ['g0'],
  )
  expect(refreshSql).toMatch(/INSERT INTO leaderboard/)
  return refreshSql
}

function plan(sql: string): string[] {
  const { sqlite } = createSqliteD1()
  const binds = (sql.match(/\?/g) ?? []).length
  const rows = sqlite
    .prepare(`EXPLAIN QUERY PLAN ${sql}`)
    .all(...Array<string>(binds).fill('x')) as PlanRow[]
  sqlite.close()
  return rows.map((row) => String(row.detail))
}

describe('plano da recomposição do ranking', () => {
  it('agrega por grupo com índice cobrindo, sem TEMP B-TREE na temporada', () => {
    const steps = plan(captureRefreshSql())

    expect(
      steps.some((s) => s.includes('COVERING INDEX idx_predictions_group (group_id=?)')),
    ).toBe(true)
    expect(steps.filter((s) => s.includes('USE TEMP B-TREE FOR GROUP BY'))).toEqual([])
    expect(steps.filter((s) => /^SCAN (p|predictions)\b/i.test(s))).toEqual([])
  })
})
