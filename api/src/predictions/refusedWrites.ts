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
