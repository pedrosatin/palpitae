import { clearStoredDrafts } from './predictionDraftStorage'
import { clearStandingsDrafts } from './standingsDraftStorage'
import { clearVisitShapes } from './visitShape'

export function clearUserStorage(): void {
  clearStoredDrafts()
  clearStandingsDrafts()
  clearVisitShapes()
}
