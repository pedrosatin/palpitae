import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  EspnHttpError,
  EspnUnavailableError,
  requireScoreboardEvents,
  type EspnGate,
  ESPN_MIN_INTERVAL_MS,
  ESPN_RETRY_BACKOFF_MS,
  ESPN_TIMEOUT_MS,
  espnScoreboardUrl,
  fetchEspnScoreboard,
  parseNonNegativeInt,
  resetEspnClientForTests,
  setEspnMinIntervalForTests,
  setEspnTimeoutForTests,
} from './espn'

describe('fetchEspnScoreboard', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn())
    resetEspnClientForTests()
    setEspnMinIntervalForTests(ESPN_MIN_INTERVAL_MS)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
    resetEspnClientForTests()
  })

  it('consulta a URL do scoreboard com a data compacta no parâmetro dates', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify({ events: [] })))

    await expect(fetchEspnScoreboard('bra.1', '20261007')).resolves.toEqual({ events: [] })
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(vi.mocked(fetch).mock.calls[0][0]).toBe(
      'https://site.api.espn.com/apis/site/v2/sports/soccer/bra.1/scoreboard?dates=20261007',
    )
  })

  it('consulta a URL do scoreboard sem query string quando yyyymmdd é omitido', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify({ events: [] })))

    await expect(fetchEspnScoreboard('conmebol.libertadores')).resolves.toEqual({ events: [] })
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(vi.mocked(fetch).mock.calls[0][0]).toBe(
      'https://site.api.espn.com/apis/site/v2/sports/soccer/conmebol.libertadores/scoreboard',
    )
  })

  it('serializa chamadas com intervalo mínimo entre inícios e sem sobreposição HTTP', async () => {
    vi.useFakeTimers()
    let inFlight = 0
    let peak = 0
    const startedAt: number[] = []

    vi.mocked(fetch).mockImplementation(async () => {
      inFlight++
      peak = Math.max(peak, inFlight)
      startedAt.push(Date.now())
      await new Promise((resolve) => setTimeout(resolve, 50))
      inFlight--
      return new Response(JSON.stringify({ events: [] }))
    })

    const first = fetchEspnScoreboard('bra.1', '20261001')
    const second = fetchEspnScoreboard('bra.1', '20261002')

    await vi.advanceTimersByTimeAsync(50)
    await first
    expect(fetch).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(ESPN_MIN_INTERVAL_MS - 51)
    expect(fetch).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(1)
    await vi.advanceTimersByTimeAsync(50)
    await second

    expect(fetch).toHaveBeenCalledTimes(2)
    expect(peak).toBe(1)
    expect(startedAt[1]! - startedAt[0]!).toBeGreaterThanOrEqual(ESPN_MIN_INTERVAL_MS)
  })

  it('retenta uma vez com backoff em 429 e aceita a segunda resposta', async () => {
    vi.useFakeTimers()
    vi.mocked(fetch)
      .mockResolvedValueOnce(new Response('Too many requests', { status: 429 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ events: [], leagues: [] })))

    const promise = fetchEspnScoreboard('eng.1', '20261005')
    await vi.advanceTimersByTimeAsync(ESPN_MIN_INTERVAL_MS)

    await expect(promise).resolves.toEqual({ events: [], leagues: [] })
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it('espaça cada tentativa HTTP (retry 429 incluso) com intervalo mínimo e peak 1', async () => {
    vi.useFakeTimers()
    let inFlight = 0
    let peak = 0
    const startedAt: number[] = []
    let retriesLeftForA = 1

    vi.mocked(fetch).mockImplementation(async (input: RequestInfo | URL) => {
      inFlight++
      peak = Math.max(peak, inFlight)
      startedAt.push(Date.now())
      const url = String(input)

      if (url.includes('dates=20261001') && retriesLeftForA > 0) {
        retriesLeftForA--
        inFlight--
        return new Response('Too many requests', { status: 429 })
      }

      await new Promise((resolve) => setTimeout(resolve, 20))
      inFlight--
      return new Response(JSON.stringify({ events: [] }))
    })

    const withRetry = fetchEspnScoreboard('bra.1', '20261001')
    const neighbor = fetchEspnScoreboard('bra.1', '20261002')

    await vi.advanceTimersByTimeAsync(ESPN_MIN_INTERVAL_MS * 3 + 100)
    await Promise.all([withRetry, neighbor])

    expect(fetch).toHaveBeenCalledTimes(3)
    expect(peak).toBe(1)
    expect(startedAt).toHaveLength(3)
    for (let i = 1; i < startedAt.length; i++) {
      expect(
        startedAt[i]! - startedAt[i - 1]!,
        `gap entre fetch ${i - 1}→${i} deve ser >= ${ESPN_MIN_INTERVAL_MS}ms (got ${startedAt[i]! - startedAt[i - 1]!}; startedAt=${startedAt.join(',')})`,
      ).toBeGreaterThanOrEqual(ESPN_MIN_INTERVAL_MS)
    }

    resetEspnClientForTests()
    setEspnMinIntervalForTests(ESPN_MIN_INTERVAL_MS)
    vi.mocked(fetch).mockReset()
    vi.mocked(fetch).mockResolvedValueOnce(new Response('Forbidden', { status: 403 }))
    await expect(fetchEspnScoreboard('bra.1', '20261005')).rejects.toThrow(
      'ESPN respondeu 403 em bra.1: Forbidden',
    )
    expect(fetch).toHaveBeenCalledTimes(1)

    resetEspnClientForTests()
    setEspnMinIntervalForTests(ESPN_MIN_INTERVAL_MS)
    vi.mocked(fetch).mockReset()
    vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify({ events: [] })))
    await expect(fetchEspnScoreboard('bra.1', '20261006')).resolves.toEqual({ events: [] })
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('retenta em 5xx e lança se a segunda tentativa também falhar', async () => {
    vi.useFakeTimers()
    vi.mocked(fetch)
      .mockResolvedValueOnce(new Response('boom', { status: 502 }))
      .mockResolvedValueOnce(new Response('boom de novo', { status: 503 }))

    const promise = fetchEspnScoreboard('bra.2', '20261005')
    const assertion = expect(promise).rejects.toThrow('ESPN respondeu 503 em bra.2: boom de novo')
    await vi.advanceTimersByTimeAsync(ESPN_MIN_INTERVAL_MS)
    await assertion
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it('smoke relógio real: retry 5xx e vizinho respeitam pacing sem ESPN live', async () => {
    let inFlight = 0
    let peak = 0
    const startedAt: number[] = []
    let firstA = true

    vi.mocked(fetch).mockImplementation(async (input: RequestInfo | URL) => {
      inFlight++
      peak = Math.max(peak, inFlight)
      startedAt.push(Date.now())
      const url = String(input)
      if (url.includes('dates=20261011') && firstA) {
        firstA = false
        inFlight--
        return new Response('bad gateway', { status: 502 })
      }
      inFlight--
      return new Response(JSON.stringify({ events: [] }))
    })

    const [retrying, neighbor] = await Promise.all([
      fetchEspnScoreboard('bra.1', '20261011'),
      fetchEspnScoreboard('bra.1', '20261012'),
    ])

    expect(retrying).toEqual({ events: [] })
    expect(neighbor).toEqual({ events: [] })
    expect(fetch).toHaveBeenCalledTimes(3)
    expect(peak).toBe(1)
    expect(startedAt).toHaveLength(3)
    // O setTimeout usa o relógio monotônico e o Date.now o de parede. Os dois arredondam
    // diferente, então o intervalo medido pode sair 1 ms menor com o pacing correto.
    const timerToleranceMs = 5
    for (let i = 1; i < startedAt.length; i++) {
      expect(startedAt[i]! - startedAt[i - 1]!).toBeGreaterThanOrEqual(
        ESPN_MIN_INTERVAL_MS - timerToleranceMs,
      )
    }
  }, 15_000)

  it('não retenta 403 Akamai nem outros 4xx (sem tempestade de retry)', async () => {
    setEspnMinIntervalForTests(0)
    vi.mocked(fetch).mockResolvedValueOnce(new Response('Forbidden', { status: 403 }))

    await expect(fetchEspnScoreboard('bra.1', '20261005')).rejects.toThrow(
      'ESPN respondeu 403 em bra.1: Forbidden',
    )
    expect(fetch).toHaveBeenCalledTimes(1)

    vi.mocked(fetch).mockResolvedValueOnce(new Response('nope', { status: 404 }))
    await expect(fetchEspnScoreboard('nao.existe', '20261005')).rejects.toThrow(
      'ESPN respondeu 404 em nao.existe: nope',
    )
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it('aborta a tentativa quando o timeout do AbortSignal dispara', async () => {
    setEspnMinIntervalForTests(0)
    setEspnTimeoutForTests(30)
    vi.mocked(fetch).mockImplementation(
      (_input: RequestInfo | URL, init?: RequestInit) =>
        new Promise((_resolve, reject) => {
          const signal = init?.signal
          if (!signal) {
            reject(new Error('signal ausente'))
            return
          }
          if (signal.aborted) {
            reject(signal.reason ?? new DOMException('The operation was aborted.', 'AbortError'))
            return
          }
          signal.addEventListener('abort', () => {
            reject(signal.reason ?? new DOMException('The operation was aborted.', 'AbortError'))
          })
        }),
    )

    await expect(fetchEspnScoreboard('bra.1', '20261005')).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof Error ||
        (typeof DOMException !== 'undefined' && err instanceof DOMException),
    )
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('expõe a URL montada com e sem data como documentação viva do formato', () => {
    expect(espnScoreboardUrl('conmebol.libertadores', '20260818')).toBe(
      'https://site.api.espn.com/apis/site/v2/sports/soccer/conmebol.libertadores/scoreboard?dates=20260818',
    )
    expect(espnScoreboardUrl('conmebol.libertadores')).toBe(
      'https://site.api.espn.com/apis/site/v2/sports/soccer/conmebol.libertadores/scoreboard',
    )
  })

  it('documenta timeout, retry e pacing exportados', () => {
    expect(ESPN_TIMEOUT_MS).toBe(10_000)
    expect(ESPN_RETRY_BACKOFF_MS).toBe(500)
    expect(ESPN_MIN_INTERVAL_MS).toBe(1_300)
  })
})

describe('fetchEspnScoreboard · telemetria por tentativa', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn())
    resetEspnClientForTests()
    setEspnMinIntervalForTests(0)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    resetEspnClientForTests()
  })

  it('reporta o sucesso com provedor, status e duração', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify({ events: [] })))
    const onAttempt = vi.fn()

    await fetchEspnScoreboard('bra.1', '20261007', onAttempt)

    expect(onAttempt).toHaveBeenCalledTimes(1)
    expect(onAttempt).toHaveBeenCalledWith({
      provider: 'espn',
      status: 200,
      durationMs: expect.any(Number),
    })
  })

  it('reporta cada tentativa do retry: 429 e depois 200', async () => {
    vi.mocked(fetch)
      .mockResolvedValueOnce(new Response('slow down', { status: 429 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ events: [] })))
    const onAttempt = vi.fn()

    await fetchEspnScoreboard('eng.1', '20261005', onAttempt)

    expect(onAttempt.mock.calls.map(([a]) => a.status)).toEqual([429, 200])
  })

  it('reporta o 403 uma única vez e mantém o erro original (sem retry)', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response('Forbidden', { status: 403 }))
    const onAttempt = vi.fn()

    await expect(fetchEspnScoreboard('bra.1', '20261005', onAttempt)).rejects.toThrow(
      'ESPN respondeu 403 em bra.1: Forbidden',
    )
    expect(onAttempt.mock.calls.map(([a]) => a.status)).toEqual([403])
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('reporta 5xx nas duas tentativas antes de lançar', async () => {
    vi.mocked(fetch)
      .mockResolvedValueOnce(new Response('a', { status: 503 }))
      .mockResolvedValueOnce(new Response('b', { status: 502 }))
    const onAttempt = vi.fn()

    await expect(fetchEspnScoreboard('bra.1', '20261005', onAttempt)).rejects.toThrow('502')
    expect(onAttempt.mock.calls.map(([a]) => a.status)).toEqual([503, 502])
  })

  it('reporta falha de rede como status 0 e relança o erro', async () => {
    vi.mocked(fetch).mockRejectedValueOnce(new TypeError('fetch failed'))
    const onAttempt = vi.fn()

    await expect(fetchEspnScoreboard('bra.1', '20261005', onAttempt)).rejects.toThrow(
      'fetch failed',
    )
    expect(onAttempt).toHaveBeenCalledWith({
      provider: 'espn',
      status: 0,
      durationMs: expect.any(Number),
    })
  })

  it('observer que lança não muda o resultado nem o número de requests', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify({ events: [{ id: '1' }] })))

    const result = await fetchEspnScoreboard('bra.1', '20261005', () => {
      throw new Error('telemetria quebrada')
    })

    expect(result).toEqual({ events: [{ id: '1' }] })
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('sem observer o comportamento é idêntico', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify({ events: [] })))

    await expect(fetchEspnScoreboard('bra.1', '20261005')).resolves.toEqual({ events: [] })
  })
})

describe('parseNonNegativeInt', () => {
  it('aceita só dígitos', () => {
    expect(parseNonNegativeInt('0')).toBe(0)
    expect(parseNonNegativeInt('12')).toBe(12)
  })

  it.each(['', '3.0', '-1', ' 2', '1e1', 'x'])('recusa %j', (raw) => {
    expect(parseNonNegativeInt(raw)).toBeNull()
  })

  it('recusa placar ausente', () => {
    expect(parseNonNegativeInt(undefined)).toBeNull()
  })
})

describe('fetchEspnScoreboard com o gate do orçamento compartilhado', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn())
    resetEspnClientForTests()
    setEspnMinIntervalForTests(0)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    resetEspnClientForTests()
  })

  const gateOf = (note: EspnGate['note'] = async () => null) => ({
    reserve: vi.fn(async () => {}),
    note: vi.fn(note),
  })

  it('reserva vaga antes de cada request e registra a resposta', async () => {
    const gate = gateOf()
    vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify({ events: [] })))

    await fetchEspnScoreboard('bra.1', '20261007', undefined, gate)

    expect(gate.reserve).toHaveBeenCalledTimes(1)
    expect(gate.note).toHaveBeenCalledWith(200, expect.any(Headers))
  })

  it('sem vaga não há request: a recusa sobe como EspnUnavailableError', async () => {
    const gate = gateOf()
    gate.reserve.mockRejectedValueOnce(new EspnUnavailableError('window_full', 123))

    await expect(fetchEspnScoreboard('bra.1', undefined, undefined, gate)).rejects.toMatchObject({
      reason: 'window_full',
      retryAt: 123,
    })
    expect(fetch).not.toHaveBeenCalled()
  })

  it('resposta que bloqueia o provedor falha na hora, sem o retry', async () => {
    const gate = gateOf(async () => ({ reason: 'blocked', retryAt: 999 }))
    vi.mocked(fetch).mockResolvedValue(new Response('proibido', { status: 403 }))

    const error = await fetchEspnScoreboard('bra.1', '20261007', undefined, gate).catch((e) => e)

    expect(error).toBeInstanceOf(EspnUnavailableError)
    expect(error).toMatchObject({ reason: 'blocked', retryAt: 999 })
    expect(error.message).toContain('403')
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('5xx tenta de novo e cada tentativa reserva a própria vaga', async () => {
    const gate = gateOf()
    vi.mocked(fetch)
      .mockResolvedValueOnce(new Response('', { status: 503 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ events: [] })))

    await fetchEspnScoreboard('bra.1', '20261007', undefined, gate)

    expect(fetch).toHaveBeenCalledTimes(2)
    expect(gate.reserve).toHaveBeenCalledTimes(2)
  })

  it('falha de rede ou timeout sobe como está (a vaga já foi gasta), não como recusa do orçamento', async () => {
    const gate = gateOf()
    vi.mocked(fetch).mockRejectedValue(new TypeError('fetch failed'))

    const error = await fetchEspnScoreboard('bra.1', undefined, undefined, gate).catch((e) => e)

    expect(error).toBeInstanceOf(TypeError)
    expect(gate.reserve).toHaveBeenCalledTimes(1)
    expect(gate.note).not.toHaveBeenCalled()
  })

  it('4xx sem bloqueio falha com EspnHttpError e o status', async () => {
    const gate = gateOf()
    vi.mocked(fetch).mockResolvedValue(new Response('', { status: 404 }))

    await expect(fetchEspnScoreboard('bra.1', undefined, undefined, gate)).rejects.toMatchObject({
      status: 404,
    })
    await expect(fetchEspnScoreboard('bra.1', undefined, undefined, gate)).rejects.toBeInstanceOf(
      EspnHttpError,
    )
  })

  it('sem gate o cliente age como antes: nada é reservado nem registrado', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response('', { status: 403 }))

    await expect(fetchEspnScoreboard('bra.1')).rejects.toMatchObject({ status: 403 })
  })

  it('conta o intervalo mínimo a partir do início do fetch, não antes de gate.reserve()', async () => {
    vi.useFakeTimers()
    try {
      setEspnMinIntervalForTests(ESPN_MIN_INTERVAL_MS)
      const fetchTimes: number[] = []
      let reserveCalls = 0
      const gate = {
        reserve: vi.fn(async () => {
          reserveCalls += 1
          if (reserveCalls === 1) {
            await new Promise<void>((resolve) => {
              setTimeout(resolve, ESPN_MIN_INTERVAL_MS + 200)
            })
          }
        }),
        note: vi.fn(async () => null),
      }
      vi.mocked(fetch).mockImplementation(async () => {
        fetchTimes.push(Date.now())
        return new Response(JSON.stringify({ events: [] }), { status: 200 })
      })

      const first = fetchEspnScoreboard('bra.1', undefined, undefined, gate)
      const second = fetchEspnScoreboard('bra.2', undefined, undefined, gate)
      await vi.advanceTimersByTimeAsync(ESPN_MIN_INTERVAL_MS * 3)
      await Promise.all([first, second])

      expect(fetchTimes).toHaveLength(2)
      expect(fetchTimes[1] - fetchTimes[0]).toBeGreaterThanOrEqual(ESPN_MIN_INTERVAL_MS)
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('requireScoreboardEvents', () => {
  it('lista vazia é válida; ausência da lista é resposta incompleta', () => {
    expect(requireScoreboardEvents({ events: [] }, 'bra.1')).toEqual([])
    expect(() => requireScoreboardEvents({}, 'bra.1')).toThrow('resposta incompleta')
    expect(() => requireScoreboardEvents(null, 'bra.1')).toThrow('resposta incompleta')
  })
})
