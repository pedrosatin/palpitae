/// <reference types="node" />
import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import { readdirSync, readFileSync } from 'node:fs'

/**
 * D1 de teste sobre SQLite em memória, com todas as migrations aplicadas.
 * Executa o SQL de produção de verdade (constraints, upserts, batches), ao
 * contrário dos fakes que só capturam binds. Só para testes.
 */
export function createSqliteD1(): { sqlite: DatabaseSync; db: D1Database } {
  const sqlite = new DatabaseSync(':memory:')
  const migrations = new URL('../../migrations/', import.meta.url)
  for (const file of readdirSync(migrations)
    .filter((f) => f.endsWith('.sql'))
    .sort()) {
    sqlite.exec(readFileSync(new URL(file, migrations), 'utf8'))
  }
  function statement(sql: string, values: SQLInputValue[]) {
    if (values.length === 0 && sql.replace(/'[^']*'|--.*/g, '').includes('?')) {
      throw new Error(`D1_ERROR: Wrong number of parameter bindings for SQL query: ${sql}`)
    }
    return sqlite.prepare(sql)
  }
  function prepare(sql: string, values: SQLInputValue[] = []) {
    return {
      bind(...args: SQLInputValue[]) {
        return prepare(sql, args)
      },
      async first() {
        return statement(sql, values).get(...values) ?? null
      },
      allSync() {
        return { results: statement(sql, values).all(...values), success: true }
      },
      async all() {
        return this.allSync()
      },
      async run() {
        const result = statement(sql, values).run(...values)
        return { success: true, meta: { changes: Number(result.changes) } }
      },
    }
  }
  const db = {
    prepare,
    async batch(statements: ReturnType<typeof prepare>[]) {
      // Sem await entre BEGIN e COMMIT. Como no D1, batches simultâneos não se intercalam.
      sqlite.exec('BEGIN')
      try {
        const total = sqlite.prepare('SELECT total_changes() AS n, changes() AS last')
        const results = statements.map((statement) => {
          const before = Number(total.get()?.n)
          const result = statement.allSync()
          const after = total.get()
          return {
            ...result,
            meta: { changes: Number(after?.n) > before ? Number(after?.last) : 0 },
          }
        })
        sqlite.exec('COMMIT')
        return results
      } catch (error) {
        sqlite.exec('ROLLBACK')
        throw error
      }
    },
  } as unknown as D1Database
  return { sqlite, db }
}
