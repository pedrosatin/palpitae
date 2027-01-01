import { QueryClient, QueryObserver } from '@tanstack/react-query'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_GROUP_PICKS_ROUND,
  fetchGroupPredictions,
  groupPredictionsQueryKey,
  invalidateGroupPredictions,
} from './groupPredictions'

function respond(body: unknown) {
  return vi.spyOn(globalThis, 'fetch').mockResolvedValue({
    ok: true,
    status: 200,
    json: async () => body,
  } as Response)
}

function firstFetchUrl(spy: ReturnType<typeof respond>): string {
  const input = spy.mock.calls[0]?.[0]
  if (typeof input === 'string') return input
  if (input instanceof URL) return input.href
  return input?.url ?? ''
}

describe('fetchGroupPredictions', () => {
  afterEach(() => vi.restoreAllMocks())

  it('devolve a resposta no formato da API', async () => {
    const body = { self_user_id: 'u1', members: [], predictions: [], open_pickers: {} }
    const spy = respond(body)
    await expect(fetchGroupPredictions('g1')).resolves.toEqual(body)
    expect(firstFetchUrl(spy)).toContain('group_id=g1')
    expect(firstFetchUrl(spy)).not.toContain('round=')
  })

  it('envia round opcional e mantém chave por rodada sob o prefixo do grupo', async () => {
    const body = {
      self_user_id: 'u1',
      round: '9',
      members: [],
      predictions: [],
      open_pickers: {},
    }
    const spy = respond(body)
    await expect(fetchGroupPredictions('g1', DEFAULT_GROUP_PICKS_ROUND)).resolves.toEqual(body)
    expect(firstFetchUrl(spy)).toContain('group_id=g1&round=default')
    expect(groupPredictionsQueryKey('g1', '9').slice(0, 3)).toEqual(groupPredictionsQueryKey('g1'))
  })

  it.each([
    ['sem a lista de palpites', { members: [] }],
    ['sem a lista de membros', { predictions: [] }],
    ['corpo nulo', null],
  ])('recusa resposta %s', async (_case, body) => {
    respond(body)
    await expect(fetchGroupPredictions('g1')).rejects.toThrow(
      'Resposta inesperada do servidor. Tente novamente.',
    )
  })
})

it('atualiza a primeira leitura ativa mesmo quando a resposta anterior chega depois', async () => {
  const client = new QueryClient()
  const queryKey = groupPredictionsQueryKey('g1', 'default')
  let finish!: (value: string) => void
  const previous = new Promise<string>((resolve) => {
    finish = resolve
  })
  const queryFn = vi.fn(async () => 'novo').mockReturnValueOnce(previous)
  const observer = new QueryObserver(client, { queryKey, queryFn })
  const unsubscribe = observer.subscribe(() => {})
  try {
    await invalidateGroupPredictions(client)
    finish('antigo')
    await previous
    expect(queryFn).toHaveBeenCalledTimes(2)
    expect(client.getQueryData(queryKey)).toBe('novo')
  } finally {
    unsubscribe()
  }
})

it('mantém uma rodada inativa inválida sem repetir a leitura em curso', async () => {
  const client = new QueryClient()
  const queryKey = groupPredictionsQueryKey('g1', '2')
  client.setQueryData(queryKey, 'anterior')
  let finish!: (value: string) => void
  const queryFn = vi.fn(() => new Promise<string>((resolve) => {
    finish = resolve
  }))
  const pending = client.prefetchQuery({ queryKey, queryFn })
  await invalidateGroupPredictions(client)
  finish('antigo')
  await pending
  expect(queryFn).toHaveBeenCalledTimes(1)
  expect(client.getQueryData(queryKey)).toBe('anterior')
  expect(client.getQueryState(queryKey)?.isInvalidated).toBe(true)
})
