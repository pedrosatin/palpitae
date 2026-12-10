import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as ga from '../../analytics/ga'
import GroupSoloInviteBanner from './GroupSoloInviteBanner'

vi.mock('../../analytics/ga', () => ({ trackEvent: vi.fn() }))
const mockTrackEvent = vi.mocked(ga.trackEvent)

describe('GroupSoloInviteBanner', () => {
  beforeEach(() => {
    mockTrackEvent.mockClear()
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: vi.fn().mockResolvedValue(undefined) },
      configurable: true,
    })
    vi.spyOn(window, 'open').mockReturnValue(null)
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('copia o link e dispara share_invite com group_solo_banner', async () => {
    render(<GroupSoloInviteBanner groupName="Os Craques" inviteCode="ABCD-EF23" />)

    fireEvent.click(screen.getByRole('button', { name: 'Copiar link' }))

    await waitFor(() => {
      expect(navigator.clipboard.writeText).toHaveBeenCalledWith(
        `${window.location.origin}/convite/ABCD-EF23`,
      )
    })
    expect(mockTrackEvent).toHaveBeenCalledWith('click_group_solo_banner_copiar_link')
    expect(mockTrackEvent).toHaveBeenCalledWith('share_invite', {
      method: 'copy_link',
      context: 'group_solo_banner',
    })
  })

  it('abre o WhatsApp e dispara share_invite com group_solo_banner', async () => {
    render(<GroupSoloInviteBanner groupName="Os Craques" inviteCode="ABCD-EF23" />)

    fireEvent.click(screen.getByRole('button', { name: 'WhatsApp' }))

    await waitFor(() => {
      expect(window.open).toHaveBeenCalled()
    })
    expect(mockTrackEvent).toHaveBeenCalledWith('click_group_solo_banner_whatsapp')
    expect(mockTrackEvent).toHaveBeenCalledWith('share_invite', {
      method: 'whatsapp',
      context: 'group_solo_banner',
    })
  })
})
