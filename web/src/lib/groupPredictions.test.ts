import { QueryClient } from '@tanstack/react-query'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  fetchGroupPredictions,
  groupPredictionsQueryKey,
  invalidateGroupPredictions,
  ownPredictionsQueryKey,
} from './groupPredictions'

function respond(body: unknown) {
  vi.spyOn(globalThis, 'fetch').mockResolvedValue({
    ok: true,
    status: 200,
    json: async () => body,
  } as Response)
}

describe('fetchGroupPredictions', () => {
  afterEach(() => vi.restoreAllMocks())

  it('devolve a resposta no formato da API', async () => {
    const body = { self_user_id: 'u1', members: [], predictions: [], open_pickers: {} }
    respond(body)
    await expect(fetchGroupPredictions('g1')).resolves.toEqual(body)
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

  it('invalida e remove o cache próprio junto ao prefixo do grupo sem colidir com o cache completo', async () => {
    const queryClient = new QueryClient()
    const groupKey = groupPredictionsQueryKey('g1')
    const ownKey = ownPredictionsQueryKey('g1', 'u1')
    queryClient.setQueryData(groupKey, { self_user_id: 'u1', members: [], predictions: [] })
    queryClient.setQueryData(ownKey, { predictions: new Map() })

    expect(queryClient.getQueryData(groupKey)).not.toEqual(queryClient.getQueryData(ownKey))

    await invalidateGroupPredictions(queryClient)
    expect(queryClient.getQueryState(groupKey)?.isInvalidated).toBe(true)
    expect(queryClient.getQueryState(ownKey)?.isInvalidated).toBe(true)

    queryClient.removeQueries({ queryKey: groupKey })
    expect(queryClient.getQueryData(groupKey)).toBeUndefined()
    expect(queryClient.getQueryData(ownKey)).toBeUndefined()
  })
})
