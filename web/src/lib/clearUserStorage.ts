import { setKnownSession } from './knownSession'
import { clearStoredDrafts } from './predictionDraftStorage'
import { clearStandingsDrafts } from './standingsDraftStorage'

export function clearUserStorage(): void {
  clearStoredDrafts()
  clearStandingsDrafts()
  setKnownSession(false)
}
