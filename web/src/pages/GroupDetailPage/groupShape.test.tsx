import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { useGroupShape, useRememberGroupShape } from './groupShape'
import type { GroupDetail } from './types'

afterEach(() => localStorage.clear())

function showTurno() {
  const client = new QueryClient()
  const { result } = renderHook(() => useGroupShape('g', 'u'), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  })
  return result.current.showTurno
}

function visit(competition_type: string) {
  const group = { member_count: 3, competition_type } as GroupDetail
  renderHook(() => useRememberGroupShape('g', group))
}

describe('forma das abas do grupo', () => {
  it('não promete o Turno sem saber se a competição é liga', () => {
    expect(showTurno()).toBe(false)
  })

  it('mostra o Turno só quando a última visita viu uma liga', () => {
    visit('league')
    expect(showTurno()).toBe(true)
    visit('cup')
    expect(showTurno()).toBe(false)
  })
})
