const PASSKEY_OFFER_KEY = 'palpitae:passkey-offer'

export type PasskeyOfferState = 'pending' | 'done'

export function readPasskeyOffer(): PasskeyOfferState | null {
  try {
    const value = localStorage.getItem(PASSKEY_OFFER_KEY)
    if (value === 'pending' || value === 'done') return value
  } catch {}
  return null
}

export function maybeOfferPasskeyAfterGoogleLogin(method: string): void {
  if (method !== 'google' && method !== 'google_onetap') return
  try {
    if (localStorage.getItem(PASSKEY_OFFER_KEY) === 'done') return
    localStorage.setItem(PASSKEY_OFFER_KEY, 'pending')
  } catch {}
}

export function dismissPasskeyOffer(): void {
  try {
    localStorage.setItem(PASSKEY_OFFER_KEY, 'done')
  } catch {}
}

export function isPasskeyOfferPending(): boolean {
  return readPasskeyOffer() === 'pending'
}
