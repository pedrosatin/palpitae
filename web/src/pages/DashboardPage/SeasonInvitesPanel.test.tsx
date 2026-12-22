import { fireEvent, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as ga from '../../analytics/ga'
import { renderWithQuery as render } from '../../test-utils'
import * as seasonInvites from '../../lib/seasonInvites'
import SeasonInvitesPanel from './SeasonInvitesPanel'

vi.mock('../../analytics/ga', () => ({ trackEvent: vi.fn() }))
vi.mock('../../lib/seasonInvites', async () => {
  const actual = await vi.importActual<typeof seasonInvites>('../../lib/seasonInvites')
  return {
    ...actual,
    fetchSeasonInvites: vi.fn(),
    acceptSeasonInvite: vi.fn(),
    ignoreSeasonInvite: vi.fn(),
  }
})

const mockTrackEvent = vi.mocked(ga.trackEvent)
const mockFetch = vi.mocked(seasonInvites.fetchSeasonInvites)
const mockAccept = vi.mocked(seasonInvites.acceptSeasonInvite)
const mockIgnore = vi.mocked(seasonInvites.ignoreSeasonInvite)

const invite: seasonInvites.SeasonInvite = {
  id: 'inv-1',
  group_id: 'g-2027',
  group_name: 'Bolão da Firma',
  competition_id: 'c-2027',
  competition_name: 'Brasileirão Série A',
  season: '2027',
  source_group_name: 'Bolão da Firma',
}

describe('SeasonInvitesPanel', () => {
  beforeEach(() => {
    mockTrackEvent.mockClear()
    mockFetch.mockReset()
    mockAccept.mockReset()
    mockIgnore.mockReset()
  })

  it('mostra o convite e aceita com um toque', async () => {
    mockFetch.mockResolvedValue([invite])
    mockAccept.mockResolvedValue({ id: 'g-2027', name: 'Bolão da Firma' })

    render(
      <MemoryRouter>
        <SeasonInvitesPanel />
      </MemoryRouter>,
    )

    expect(await screen.findByText('Bolão da Firma')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Aceitar' }))

    await waitFor(() => {
      expect(mockAccept).toHaveBeenCalledWith('inv-1')
    })
    expect(mockTrackEvent).toHaveBeenCalledWith('click_season_invite_accept')
  })

  it('ignora o convite e tira o card da lista', async () => {
    mockFetch.mockResolvedValue([invite])
    mockIgnore.mockResolvedValue(undefined)

    render(
      <MemoryRouter>
        <SeasonInvitesPanel />
      </MemoryRouter>,
    )

    expect(await screen.findByText('Bolão da Firma')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Ignorar' }))

    await waitFor(() => {
      expect(mockIgnore).toHaveBeenCalledWith('inv-1')
    })
    expect(screen.queryByText('Bolão da Firma')).not.toBeInTheDocument()
  })

  it('não renderiza nada sem convites', async () => {
    mockFetch.mockResolvedValue([])
    const { container } = render(
      <MemoryRouter>
        <SeasonInvitesPanel />
      </MemoryRouter>,
    )
    await waitFor(() => {
      expect(mockFetch).toHaveBeenCalled()
    })
    expect(container).toBeEmptyDOMElement()
  })
})
