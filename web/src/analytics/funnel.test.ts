import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as ga from './ga'
import {
  markLoginStarted,
  trackApproveJoinRequest,
  trackJoinGroup,
  trackJoinRequest,
  trackLoginIfPending,
  trackShareInvite,
} from './funnel'
import { captureGuideOrigin } from './guideOrigin'

vi.mock('./ga', () => ({ trackEvent: vi.fn() }))
const mockTrackEvent = vi.mocked(ga.trackEvent)

beforeEach(() => {
  mockTrackEvent.mockClear()
  sessionStorage.clear()
})

describe('funnel events', () => {
  it('attributes a completed login to its guide without tracking failed login', () => {
    captureGuideOrigin('?from=guia_planilha-de-bolao')
    markLoginStarted()
    expect(trackLoginIfPending(false)).toBeNull()
    expect(mockTrackEvent).not.toHaveBeenCalled()
    markLoginStarted()
    expect(trackLoginIfPending(true)).toBe('google')
    expect(mockTrackEvent).toHaveBeenCalledWith('login', {
      method: 'google',
      origem: 'guia_planilha-de-bolao',
    })
  })
  it('trackShareInvite sends share_invite with method and context', () => {
    trackShareInvite('whatsapp', 'create_group')
    expect(mockTrackEvent).toHaveBeenCalledWith('share_invite', {
      method: 'whatsapp',
      context: 'create_group',
    })
  })

  it('trackShareInvite accepts group_solo_banner and first_prediction_solo contexts', () => {
    trackShareInvite('copy_link', 'group_solo_banner')
    trackShareInvite('whatsapp', 'first_prediction_solo')
    expect(mockTrackEvent).toHaveBeenNthCalledWith(1, 'share_invite', {
      method: 'copy_link',
      context: 'group_solo_banner',
    })
    expect(mockTrackEvent).toHaveBeenNthCalledWith(2, 'share_invite', {
      method: 'whatsapp',
      context: 'first_prediction_solo',
    })
  })

  it('trackJoinGroup sends join_group with the entry method and no group id', () => {
    trackJoinGroup('convite_link')
    expect(mockTrackEvent).toHaveBeenCalledWith('join_group', {
      entry_method: 'convite_link',
    })
  })

  it('trackJoinRequest envia join_request', () => {
    trackJoinRequest()
    expect(mockTrackEvent).toHaveBeenCalledWith('join_request')
  })

  it('trackApproveJoinRequest envia approve_join_request sem params', () => {
    trackApproveJoinRequest()
    expect(mockTrackEvent).toHaveBeenCalledWith('approve_join_request')
  })

  it('tracks login only after a sign-in click and only once', () => {
    markLoginStarted()
    expect(trackLoginIfPending(true)).toBe('google')
    expect(trackLoginIfPending(true)).toBeNull()

    expect(mockTrackEvent).toHaveBeenCalledTimes(1)
    expect(mockTrackEvent).toHaveBeenCalledWith('login', { method: 'google' })
  })

  it('drops the pending mark without tracking when the session is missing', () => {
    markLoginStarted()
    expect(trackLoginIfPending(false)).toBeNull()
    expect(trackLoginIfPending(true)).toBeNull()

    expect(mockTrackEvent).not.toHaveBeenCalled()
  })

  it('aceita passkey como método de login pendente', () => {
    markLoginStarted('passkey')
    expect(trackLoginIfPending(true)).toBe('passkey')
    expect(mockTrackEvent).toHaveBeenCalledWith('login', { method: 'passkey' })
  })

  it('survives a storage that throws', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked')
    })

    expect(() => markLoginStarted()).not.toThrow()
    expect(() => trackLoginIfPending(true)).not.toThrow()
    expect(mockTrackEvent).not.toHaveBeenCalled()
    vi.restoreAllMocks()
  })
})
