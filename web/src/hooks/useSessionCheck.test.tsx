import { renderHook, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { markLoginStarted } from '../analytics/funnel'
import { setKnownSession } from '../lib/knownSession'
import { useSessionCheck } from './useSessionCheck'

vi.mock(import('../config'), async (original) => ({
  ...(await original()),
  buildApiUrl: (path: string) => '/api' + path,
}))

beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json({ authenticated: false })),
  )
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  document.cookie = 'has_session=; Max-Age=0; Path=/'
  document.cookie = 'homolog_has_session=; Max-Age=0; Path=/'
  localStorage.clear()
  sessionStorage.clear()
})

it('dispensa /auth/me na visita anônima mesmo com marcador de outro ambiente', async () => {
  document.cookie = 'homolog_has_session=1; Path=/'
  const { result } = renderHook(useSessionCheck, { wrapper: MemoryRouter })
  await waitFor(() => expect(result.current.status).toBe('unauthenticated'))
  expect(fetch).not.toHaveBeenCalled()
})

it.each([
  [
    'marcador',
    () => {
      document.cookie = 'has_session=1; Path=/'
    },
  ],
  [
    'homologação',
    () => {
      vi.stubEnv('VITE_HOMOLOG', '1')
      document.cookie = 'homolog_has_session=1; Path=/'
    },
  ],
  ['sessão anterior ao marcador', () => setKnownSession(true)],
  ['retorno de login', () => markLoginStarted()],
] as const)('consulta a API e respeita a resposta anônima com %s', async (_, setup) => {
  setup()
  const { result } = renderHook(useSessionCheck, { wrapper: MemoryRouter })
  await waitFor(() => expect(result.current.status).toBe('unauthenticated'))
  expect(fetch).toHaveBeenCalledWith('/api/auth/me', { credentials: 'include' })
})
