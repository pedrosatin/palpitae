import type { Context } from 'hono'
import type { AppContext } from '../types'
import { classifyRefusals, type PlannedPick } from './guardedUpsert'
import type { D1Result } from '@cloudflare/workers-types'

export type PlannedWrite = {
  matchId: string
  result: { saved: number; replaced: number }
  replaces: boolean
}

export function refusedWrites(writes: PlannedWrite[], written: D1Result[]): PlannedWrite[] {
  return writes.filter((_, i) => written[i].meta.changes === 0)
}

export function discountRefused(refused: PlannedWrite[]): string[] {
  for (const { result, replaces } of refused) {
    result.saved -= 1
    if (replaces) result.replaced -= 1
  }
  return [...new Set(refused.map((write) => write.matchId))]
}

export const LOCKED_ERROR = { error: 'Palpite bloqueado — o jogo já começou' }

export async function singleRefusalResponse(
  c: Context<AppContext>,
  userId: string,
  groupId: string,
  pick: PlannedPick,
) {
  if (!pick.expected) return c.json(LOCKED_ERROR, 422)
  const results = await classifyRefusals(c.env.DB, userId, groupId, [pick])
  const result = results.get(pick.id)
  if (result === 'saved') return c.json({ ok: true })
  if (result === 'locked') return c.json(LOCKED_ERROR, 422)
  return c.json(
    { error: 'O jogo ou o palpite mudou. Recarregue a página antes de salvar.' },
    409,
  )
}
