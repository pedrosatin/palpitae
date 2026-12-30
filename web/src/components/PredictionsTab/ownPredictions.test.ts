import { QueryClient } from '@tanstack/react-query'
import { expect, it } from 'vitest'
import { groupPredictionsQueryKey, invalidateGroupPredictions } from '../../lib/groupPredictions'
import { ownPredictionsQueryOptions } from './ownPredictions'

it('invalida e remove o cache próprio junto ao prefixo do grupo sem colidir com o cache completo', async () => {
  const queryClient = new QueryClient()
  const groupKey = groupPredictionsQueryKey('g1')
  const ownKey = ownPredictionsQueryOptions('g1', 'u1').queryKey
  queryClient.setQueryData(groupKey, { self_user_id: 'u1', members: [], predictions: [] })
  queryClient.setQueryData(ownKey, { predictions: new Map(), importCompleted: false, importSources: null })

  expect(queryClient.getQueryData(groupKey)).not.toEqual(queryClient.getQueryData(ownKey))

  await invalidateGroupPredictions(queryClient)
  expect(queryClient.getQueryState(groupKey)?.isInvalidated).toBe(true)
  expect(queryClient.getQueryState(ownKey)?.isInvalidated).toBe(true)

  queryClient.removeQueries({ queryKey: groupKey })
  expect(queryClient.getQueryData(groupKey)).toBeUndefined()
  expect(queryClient.getQueryData(ownKey)).toBeUndefined()
})
