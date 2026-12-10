import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as ga from '../../analytics/ga'
import SoloInviteAfterSave from './SoloInviteAfterSave'

vi.mock('../../analytics/ga', () => ({ trackEvent: vi.fn() }))
const mockTrackEvent = vi.mocked(ga.trackEvent)

describe('SoloInviteAfterSave', () => {
  beforeEach(() => {
    mockTrackEvent.mockClear()
    vi.spyOn(window, 'open').mockReturnValue(null)
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('mostra o CTA e dispara share_invite com first_prediction_solo', async () => {
    render(<SoloInviteAfterSave groupName="Os Craques" inviteCode="ABCD-EF23" />)

    expect(screen.getByRole('status')).toHaveTextContent(
      'Palpite salvo! Chama a galera no WhatsApp',
    )
    fireEvent.click(screen.getByRole('button', { name: 'WhatsApp' }))

    await waitFor(() => {
      expect(window.open).toHaveBeenCalled()
    })
    expect(mockTrackEvent).toHaveBeenCalledWith('click_first_prediction_solo_whatsapp')
    expect(mockTrackEvent).toHaveBeenCalledWith('share_invite', {
      method: 'whatsapp',
      context: 'first_prediction_solo',
    })
  })
})
