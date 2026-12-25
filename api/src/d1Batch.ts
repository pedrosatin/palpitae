import type { D1Database, D1PreparedStatement, D1Result } from '@cloudflare/workers-types'

/** Limite de instruções por `db.batch` do D1. */
export const D1_BATCH_LIMIT = 100

/**
 * Executa as instruções em lotes de 100, em paralelo. Cada lote é uma transação
 * própria: a atomicidade vale dentro do lote, não entre eles.
 */
export async function runInBatches(
  db: D1Database,
  statements: D1PreparedStatement[],
): Promise<D1Result[]> {
  const batches = []
  for (let i = 0; i < statements.length; i += D1_BATCH_LIMIT) {
    batches.push(db.batch(statements.slice(i, i + D1_BATCH_LIMIT)))
  }
  return (await Promise.all(batches)).flat()
}
