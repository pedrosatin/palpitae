import { act, waitFor } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { apiFetch } from '../lib/api'
import { renderHookWithQuery } from '../test-utils'
import { LIVE_PARTIAL_POLL_MS, useCurrentPartial, useLivePartial } from './useLivePartial'

vi.mock('../lib/api', () => ({
  apiFetch: vi.fn(),
}))

const mockApiFetch = vi.mocked(apiFetch)

function mockResponse(body: unknown, ok = true) {
  return { ok, json: async () => body } as Response
}

describe('useLivePartial', () => {
  beforeEach(() => {
    mockApiFetch.mockReset()
  })

  it('carrega a parcial ao vivo do grupo', async () => {
    const body = {
      status: 'live',
      round: '5',
      updated_at: '2026-03-01T15:30:00Z',
      standings: [{ user_id: 'u1', position: 1, round_points: 6, round_exact: 2 }],
    }
    mockApiFetch.mockResolvedValueOnce(mockResponse(body))

    const { result } = renderHookWithQuery(() => useLivePartial('g1'))
    expect(result.current.loading).toBe(true)
    await waitFor(() => expect(result.current.loading).toBe(false))

    expect(result.current.partial).toEqual(body)
    expect(mockApiFetch).toHaveBeenCalledWith(
      expect.stringContaining('/groups/g1/live-partial'),
      expect.anything(),
    )
  })

  it('trata none e erro como sem parcial', async () => {
    mockApiFetch.mockResolvedValueOnce(mockResponse({ status: 'none' }))
    const none = renderHookWithQuery(() => useLivePartial('g1'))
    await waitFor(() => expect(none.result.current.loading).toBe(false))
    expect(none.result.current.partial).toEqual({ status: 'none' })

    mockApiFetch.mockResolvedValueOnce(mockResponse({ error: 'x' }, false))
    const failed = renderHookWithQuery(() => useLivePartial('g2'))
    await waitFor(() => expect(failed.result.current.loading).toBe(false))
    expect(failed.result.current.partial).toEqual({ status: 'none' })
  })

  it('agenda polling só enquanto a parcial está ao vivo', async () => {
    mockApiFetch.mockResolvedValue(
      mockResponse({
        status: 'live',
        round: '5',
        updated_at: '2026-03-01T15:30:00Z',
        standings: [],
      }),
    )
    const { result, queryClient } = renderHookWithQuery(() => useLivePartial('g1'))
    await waitFor(() => expect(result.current.partial.status).toBe('live'))

    const query = queryClient.getQueryCache().find({ queryKey: ['groups', 'live-partial', 'g1'] })
    const options = query?.options as { refetchInterval?: unknown } | undefined
    const interval = options?.refetchInterval
    const resolved =
      typeof interval === 'function' ? interval(query as never) : interval
    expect(resolved).toBe(LIVE_PARTIAL_POLL_MS)
  })
})

it('retoma a parcial sem remontar depois de um atraso do cron', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
  try {
    const live = { status: 'live', round: '5', standings: [], updated_at: new Date().toISOString() }
    mockApiFetch.mockReset()
      .mockResolvedValueOnce(mockResponse({ ...live, next_start: new Date().toISOString() }))
      .mockResolvedValueOnce(mockResponse({ status: 'none', stale: true }))
      .mockResolvedValueOnce(mockResponse(live))
    const { result } = renderHookWithQuery(() => useLivePartial('g1'))
    await vi.waitFor(() => expect(result.current.partial.status).toBe('live'))
    await act(() => vi.advanceTimersByTimeAsync(LIVE_PARTIAL_POLL_MS))
    await vi.waitFor(() => expect(result.current.partial.status).toBe('none'))
    await act(() => vi.advanceTimersByTimeAsync(LIVE_PARTIAL_POLL_MS))
    await vi.waitFor(() => expect(result.current.partial.status).toBe('live'))
  } finally {
    vi.useRealTimers()
  }
})

describe('useCurrentPartial', () => {
  beforeEach(() => {
    mockApiFetch.mockReset()
  })

  it('não agenda interval de 15s desde o mount quando não há parcial ao vivo', async () => {
    vi.useFakeTimers()
    try {
      const setIntervalSpy = vi.spyOn(globalThis, 'setInterval')
      mockApiFetch.mockResolvedValueOnce(mockResponse({ status: 'none' }))

      let renders = 0
      const { result } = renderHookWithQuery(() => {
        renders += 1
        return useCurrentPartial('g1')
      })
      await vi.waitFor(() => expect(result.current.loading).toBe(false))
      expect(result.current.partial).toEqual({ status: 'none' })
      expect(setIntervalSpy.mock.calls.some((call) => call[1] === 15_000)).toBe(false)

      const rendersAfterMount = renders
      await act(() => vi.advanceTimersByTimeAsync(60_000))
      expect(renders).toBe(rendersAfterMount)
    } finally {
      vi.useRealTimers()
    }
  })

  it('expira a parcial no horário exato de TTL sem polling de 15s', async () => {
    vi.useFakeTimers()
    try {
      const start = new Date('2026-03-01T15:00:00Z').getTime()
      vi.setSystemTime(start)
      mockApiFetch.mockResolvedValue(
        mockResponse({
          status: 'live',
          round: '5',
          updated_at: new Date(start).toISOString(),
          standings: [{ user_id: 'u1', position: 1, round_points: 6, round_exact: 2 }],
        }),
      )

      const { result } = renderHookWithQuery(() => useCurrentPartial('g1'))
      await vi.waitFor(() => expect(result.current.partial.status).toBe('live'))

      const remaining = start + 15 * 60_000 - Date.now()
      await act(() => vi.advanceTimersByTimeAsync(remaining - 1))
      expect(result.current.partial.status).toBe('live')

      await act(() => vi.advanceTimersByTimeAsync(1))
      expect(result.current.partial).toEqual({ status: 'none' })
    } finally {
      vi.useRealTimers()
    }
  })

  it('considera next_start ao estender a validade da parcial', async () => {
    vi.useFakeTimers()
    try {
      const start = new Date('2026-03-01T15:00:00Z').getTime()
      vi.setSystemTime(start)
      mockApiFetch.mockResolvedValue(
        mockResponse({
          status: 'live',
          round: '5',
          updated_at: new Date(start).toISOString(),
          next_start: new Date(start + 10 * 60_000).toISOString(),
          standings: [],
        }),
      )

      const { result } = renderHookWithQuery(() => useCurrentPartial('g1'))
      await vi.waitFor(() => expect(result.current.partial.status).toBe('live'))

      await act(() => vi.advanceTimersByTimeAsync(20 * 60_000))
      expect(result.current.partial.status).toBe('live')

      await act(() => vi.advanceTimersByTimeAsync(5 * 60_000))
      expect(result.current.partial).toEqual({ status: 'none' })
    } finally {
      vi.useRealTimers()
    }
  })

  it('trata parcial já expirada vinda do servidor como none', async () => {
    vi.useFakeTimers()
    try {
      const start = new Date('2026-03-01T15:00:00Z').getTime()
      vi.setSystemTime(start)
      mockApiFetch.mockResolvedValueOnce(
        mockResponse({
          status: 'live',
          round: '5',
          updated_at: new Date(start - 20 * 60_000).toISOString(),
          standings: [],
        }),
      )

      const { result } = renderHookWithQuery(() => useCurrentPartial('g1'))
      await vi.waitFor(() => expect(result.current.loading).toBe(false))
      expect(result.current.partial).toEqual({ status: 'none' })
    } finally {
      vi.useRealTimers()
    }
  })

  it('nunca expõe status live nem por um render para parcial expirada após longo idle', async () => {
    vi.useFakeTimers()
    try {
      const start = new Date('2026-03-01T15:00:00Z').getTime()
      vi.setSystemTime(start)
      mockApiFetch
        .mockResolvedValueOnce(mockResponse({ status: 'none' }))
        .mockResolvedValueOnce(
          mockResponse({
            status: 'live',
            round: '5',
            updated_at: new Date(start + 10 * 60_000).toISOString(),
            standings: [],
          }),
        )

      const seenStatuses: string[] = []
      const { result, queryClient } = renderHookWithQuery(() => {
        const value = useCurrentPartial('g1')
        seenStatuses.push(value.partial.status)
        return value
      })
      await vi.waitFor(() => expect(result.current.loading).toBe(false))

      const rendersBeforeRefetch = seenStatuses.length
      vi.setSystemTime(start + 30 * 60_000)
      await act(async () => {
        await queryClient.refetchQueries({ queryKey: ['groups', 'live-partial', 'g1'] })
        await vi.advanceTimersByTimeAsync(1)
      })

      expect(seenStatuses.length).toBeGreaterThan(rendersBeforeRefetch)
      expect(result.current.partial).toEqual({ status: 'none' })
      expect(seenStatuses).not.toContain('live')
    } finally {
      vi.useRealTimers()
    }
  })
})
