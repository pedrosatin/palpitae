import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, expect, it, vi, type MockInstance } from 'vitest'
import { groupDetailQueryKey } from './hooks'
import type { Tab } from './types'
import { useVisibleTab } from './useVisibleTab'

let queryClient: QueryClient
let fetchMock: MockInstance<typeof globalThis.fetch>

beforeEach(() => {
  queryClient = new QueryClient()
  fetchMock = vi
    .spyOn(globalThis, 'fetch')
    .mockImplementation(() => new Promise<Response>(() => {}))
})

afterEach(() => {
  queryClient.clear()
  vi.restoreAllMocks()
})

function open(groupId: string, tab: Tab) {
  return renderHook(({ groupId, tab }) => useVisibleTab(groupId, 'u1', tab), {
    initialProps: { groupId, tab },
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    ),
  })
}

function requested(part: string) {
  return fetchMock.mock.calls.filter(([input]) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    return url.includes(part)
  }).length
}

it('adianta os palpites só enquanto o detalhe do grupo não está em cache', () => {
  open('g1', 'predictions').unmount()
  expect(requested('/predictions?group_id=g1')).toBe(1)

  queryClient.setQueryData(groupDetailQueryKey('g2'), { id: 'g2' })
  open('g2', 'predictions')
  expect(requested('/predictions?group_id=g2')).toBe(0)
})

it('ao trocar de grupo, adianta os dados da aba aberta no grupo novo', () => {
  const { rerender } = open('g1', 'leaderboard')
  expect(requested('/groups/g1/members')).toBe(1)

  rerender({ groupId: 'g2', tab: 'predictions' })
  expect(requested('/predictions?group_id=g2')).toBe(1)
  expect(requested('/groups/g2/members')).toBe(0)
})
