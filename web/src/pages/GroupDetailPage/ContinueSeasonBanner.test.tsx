import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as ga from '../../analytics/ga'
import * as seasonInvites from '../../lib/seasonInvites'
import ContinueSeasonBanner from './ContinueSeasonBanner'

vi.mock('../../analytics/ga', () => ({ trackEvent: vi.fn() }))
vi.mock('../../lib/seasonInvites', async () => {
  const actual = await vi.importActual<typeof seasonInvites>('../../lib/seasonInvites')
  return { ...actual, continueGroupSeason: vi.fn() }
})

const mockTrackEvent = vi.mocked(ga.trackEvent)
const mockContinue = vi.mocked(seasonInvites.continueGroupSeason)

function renderBanner(
  nextSeason: seasonInvites.NextSeasonInfo = {
    competition_id: 'c-2027',
    competition_name: 'Brasileirão Série A',
    season: '2027',
    successor_group_id: null,
  },
) {
  return render(
    <MemoryRouter>
      <ContinueSeasonBanner groupId="group-2026" nextSeason={nextSeason} />
    </MemoryRouter>,
  )
}

describe('ContinueSeasonBanner', () => {
  beforeEach(() => {
    mockTrackEvent.mockClear()
    mockContinue.mockReset()
  })

  it('continua o grupo e navega para o sucessor', async () => {
    mockContinue.mockResolvedValue({
      group: { id: 'group-2027', name: 'Bolão', competition_id: 'c-2027' },
      created: true,
    })
    renderBanner()

    fireEvent.click(screen.getByRole('button', { name: 'Continuar na próxima temporada' }))

    await waitFor(() => {
      expect(mockContinue).toHaveBeenCalledWith('group-2026')
    })
    expect(mockTrackEvent).toHaveBeenCalledWith('click_group_continue_season')
  })

  it('abre o sucessor já criado sem chamar a API de novo', async () => {
    renderBanner({
      competition_id: 'c-2027',
      competition_name: 'Brasileirão Série A',
      season: '2027',
      successor_group_id: 'group-2027',
    })

    fireEvent.click(screen.getByRole('button', { name: 'Abrir grupo 2027' }))

    expect(mockContinue).not.toHaveBeenCalled()
    expect(mockTrackEvent).toHaveBeenCalledWith('click_group_open_next_season')
  })
})
