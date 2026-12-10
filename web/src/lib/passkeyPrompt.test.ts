import { beforeEach, describe, expect, it } from 'vitest'
import {
  dismissPasskeyOffer,
  isPasskeyOfferPending,
  maybeOfferPasskeyAfterGoogleLogin,
  readPasskeyOffer,
} from './passkeyPrompt'

describe('passkeyPrompt', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  it('marca pending só depois de login Google e só uma vez', () => {
    maybeOfferPasskeyAfterGoogleLogin('passkey')
    expect(readPasskeyOffer()).toBeNull()

    maybeOfferPasskeyAfterGoogleLogin('google')
    expect(isPasskeyOfferPending()).toBe(true)

    dismissPasskeyOffer()
    expect(isPasskeyOfferPending()).toBe(false)
    expect(readPasskeyOffer()).toBe('done')

    maybeOfferPasskeyAfterGoogleLogin('google_onetap')
    expect(readPasskeyOffer()).toBe('done')
  })

  it('done na primeira exibição impede novo pending', () => {
    maybeOfferPasskeyAfterGoogleLogin('google')
    expect(isPasskeyOfferPending()).toBe(true)
    dismissPasskeyOffer()
    maybeOfferPasskeyAfterGoogleLogin('google')
    expect(readPasskeyOffer()).toBe('done')
    expect(isPasskeyOfferPending()).toBe(false)
  })
})
