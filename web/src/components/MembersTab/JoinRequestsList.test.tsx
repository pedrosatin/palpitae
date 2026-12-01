import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderWithQuery } from '../../test-utils'
import JoinRequestsList from './JoinRequestsList'

vi.mock('../../analytics/funnel', () => ({
  trackApproveJoinRequest: vi.fn(),
  trackJoinRequest: vi.fn(),
}))

vi.mock('../../analytics/ga', () => ({
  trackEvent: vi.fn(),
}))

vi.mock('../../lib/api', async () => {
  const actual = await vi.importActual<typeof import('../../lib/api')>('../../lib/api')
  return { ...actual, apiFetch: vi.fn() }
})

import { apiFetch } from '../../lib/api'
import { trackApproveJoinRequest } from '../../analytics/funnel'

describe('JoinRequestsList', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('lista pedidos e aprova com approve_join_request', async () => {
    vi.mocked(apiFetch)
      .mockResolvedValueOnce(
        Response.json({
          requests: [
            {
              id: 'req1',
              user_id: 'u2',
              display_name: 'Carla',
              avatar_url: null,
              created_at: '2026-11-18T12:00:00Z',
            },
          ],
        }),
      )
      .mockResolvedValueOnce(Response.json({ group: { id: 'g1', name: 'Firma' } }))

    renderWithQuery(<JoinRequestsList groupId="g1" />)
    expect(await screen.findByText('Carla')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Aprovar' }))
    await waitFor(() => expect(trackApproveJoinRequest).toHaveBeenCalled())
    await waitFor(() => expect(screen.queryByText('Carla')).not.toBeInTheDocument())
  })

  it('depois de decidir, leva o foco ao mesmo botão do pedido seguinte e, sem pedidos, ao destino vazio', async () => {
    const request = (id: string, name: string) => ({
      id,
      user_id: `u-${id}`,
      display_name: name,
      avatar_url: null,
      created_at: '2026-11-18T12:00:00Z',
    })
    vi.mocked(apiFetch)
      .mockResolvedValueOnce(Response.json({ requests: [request('req1', 'Carla'), request('req2', 'Davi')] }))
      .mockResolvedValueOnce(Response.json({ group: { id: 'g1', name: 'Firma' } }))
      .mockResolvedValueOnce(Response.json({}))
    const emptyFocusRef = { current: document.createElement('p') }
    emptyFocusRef.current.tabIndex = -1
    document.body.append(emptyFocusRef.current)

    renderWithQuery(<JoinRequestsList groupId="g1" emptyFocusRef={emptyFocusRef} />)
    expect(await screen.findByText('Carla')).toBeInTheDocument()
    await userEvent.click(screen.getAllByRole('button', { name: 'Aprovar' })[0])

    await waitFor(() => {
      const focused = document.activeElement as HTMLElement
      expect(focused.textContent).toBe('Aprovar')
      expect(focused.closest('li')?.textContent).toContain('Davi')
    })

    await userEvent.click(document.activeElement as HTMLElement)
    await waitFor(() => expect(document.activeElement).toBe(emptyFocusRef.current))
    emptyFocusRef.current.remove()
  })
})
