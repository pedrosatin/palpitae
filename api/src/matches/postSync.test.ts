import { describe, expect, it, vi } from 'vitest'
import { logPostSyncFailures } from './postSync'
import type { DrainRun, ProviderWorkItem } from './providerWork'

const item: ProviderWorkItem = {
  kind: 'discovery',
  competitionCode: 'BSA',
  season: '2026',
  round: '1',
  competitionId: '',
  attempts: 0,
  leaseOwner: '',
}

function runWith(post: DrainRun['outcomes'][number]): DrainRun {
  return { claimed: 1, done: 1, requeued: 0, failed: 0, released: 0, leaseLost: 0, outcomes: [post] }
}

describe('logPostSyncFailures', () => {
  it('conta a falha silenciosa sem registrar football_api_error', () => {
    const ae = { writeDataPoint: vi.fn() }
    const count = logPostSyncFailures(
      ae as never,
      runWith({ item, status: 'done', post: { kind: 'silent_error', message: 'status não avançou' } }),
    )
    expect(count).toBe(1)
    expect(ae.writeDataPoint).not.toHaveBeenCalled()
  })

  it('conta e registra a falha comum', () => {
    const ae = { writeDataPoint: vi.fn() }
    const count = logPostSyncFailures(
      ae as never,
      runWith({ item, status: 'done', post: { kind: 'error', message: 'falhou' } }),
    )
    expect(count).toBe(1)
    expect(ae.writeDataPoint).toHaveBeenCalledTimes(1)
  })

  it('não conta item sem falha no pós-sync', () => {
    expect(logPostSyncFailures(undefined, runWith({ item, status: 'done' }))).toBe(0)
  })
})
