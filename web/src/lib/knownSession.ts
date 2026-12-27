import { SESSION_EXPIRED_EVENT } from './api'
import { clearVisitShapes, resumeVisitShapes, stopVisitShapesEndedElsewhere } from './visitShape'

const KNOWN_SESSION_KEY = 'palpitae:sessao-conhecida'

export function hasKnownSession(): boolean {
  try {
    return localStorage.getItem(KNOWN_SESSION_KEY) === '1'
  } catch {
    return false
  }
}

export function setKnownSession(known: boolean) {
  if (known) resumeVisitShapes()
  else clearVisitShapes()
  try {
    if (known) localStorage.setItem(KNOWN_SESSION_KEY, '1')
    else localStorage.removeItem(KNOWN_SESSION_KEY)
  } catch {
    return
  }
}

export function rejectedSession(status: number) {
  if (status === 401) setKnownSession(false)
  return new Error('unauthenticated')
}

export function forgetVisitShapesOnExpiry() {
  if (typeof window === 'undefined') return
  window.addEventListener(SESSION_EXPIRED_EVENT, () => setKnownSession(false))
  stopVisitShapesEndedElsewhere()
}
