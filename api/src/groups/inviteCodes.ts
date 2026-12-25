import type { D1Database } from '@cloudflare/workers-types'

function generateInviteCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  const array = new Uint8Array(8)
  crypto.getRandomValues(array)
  const raw = Array.from(array)
    .map((b) => chars[b % chars.length])
    .join('')
  return `${raw.slice(0, 4)}-${raw.slice(4)}`
}

/**
 * Sorteia 5 códigos e devolve o primeiro que ainda não existe, ou null se todos
 * colidirem. Usado na criação do grupo, na troca de convite e na continuação
 * de temporada.
 */
export async function pickUniqueInviteCode(db: D1Database): Promise<string | null> {
  const candidates = Array.from({ length: 5 }, () => generateInviteCode())
  const placeholders = candidates.map(() => '?').join(',')
  const existing = await db
    .prepare(`SELECT invite_code FROM groups WHERE invite_code IN (${placeholders})`)
    .bind(...candidates)
    .all<{ invite_code: string }>()
  const existingSet = new Set(existing.results.map((r) => r.invite_code))
  return candidates.find((c) => !existingSet.has(c)) ?? null
}

/**
 * Erro do D1 quando a escrita viola um índice UNIQUE: colisão de convite entre
 * a consulta e a gravação, ou pedido pendente repetido no claim de aprovação.
 */
export function isUniqueViolation(error: unknown): boolean {
  return error instanceof Error && /UNIQUE constraint failed/i.test(error.message)
}
