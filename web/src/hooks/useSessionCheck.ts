import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import type { CompleteOneTap } from '../components/PublicEntry/GoogleOneTap'
import { hasPendingLogin, trackLoginIfPending } from '../analytics/funnel'
import { buildApiUrl } from '../config'
import { clearSessionExpired } from '../lib/api'
import { hasKnownSession, rejectedSession, setKnownSession } from '../lib/knownSession'
import { resetOneTapAutoSelect } from '../lib/oneTapPreference'
import { maybeOfferPasskeyAfterGoogleLogin } from '../lib/passkeyPrompt'
import { appQueryClient } from '../lib/queryClient'
import type { User } from '../types'

export type AuthStatus = 'loading' | 'authenticated' | 'unauthenticated' | 'unavailable' | 'unknown'

type SessionData = { user: User } | { authenticated: false }

function parseSessionResponse(res: Response) {
  if (res.status >= 500) return Promise.resolve(null)
  if (!res.ok) throw rejectedSession(res.status)
  return res.json() as Promise<SessionData>
}

function acceptUser(
  user: User,
  afterSignIn: (() => void) | undefined,
  setUser: (user: User | null) => void,
  setStatus: (status: AuthStatus) => void,
) {
  afterSignIn?.()
  clearSessionExpired()
  setUser(user)
  setStatus('authenticated')
  setKnownSession(true)
  const loginMethod = trackLoginIfPending(true)
  if (loginMethod) maybeOfferPasskeyAfterGoogleLogin(loginMethod)
  if (loginMethod || afterSignIn) resetOneTapAutoSelect()
}

function settleSession(
  data: SessionData | null,
  afterSignIn: (() => void) | undefined,
  setUser: (user: User | null) => void,
  setStatus: (status: AuthStatus) => void,
) {
  if (data === null) {
    setStatus('unavailable')
    return
  }
  if ('user' in data) {
    acceptUser(data.user, afterSignIn, setUser, setStatus)
    return
  }
  setStatus('unauthenticated')
  setKnownSession(false)
  trackLoginIfPending(false)
}

function shouldCheckSessionOnMount(): boolean {
  if (!buildApiUrl('/auth/me').startsWith('/') || hasKnownSession() || hasPendingLogin())
    return true
  const marker = import.meta.env.VITE_HOMOLOG === '1' ? 'homolog_has_session=1' : 'has_session=1'
  try {
    return document.cookie.split(';').some((cookie) => cookie.trim() === marker)
  } catch {
    return true
  }
}

function runSessionCheck(
  isCurrent: () => boolean,
  afterSignIn: (() => void) | undefined,
  setUser: (user: User | null) => void,
  setStatus: (status: AuthStatus) => void,
  setRetrying: (retrying: boolean) => void,
) {
  appQueryClient.clear()
  return fetch(buildApiUrl('/auth/me'), { credentials: 'include' })
    .then(parseSessionResponse)
    .then((data) => {
      if (isCurrent()) settleSession(data, afterSignIn, setUser, setStatus)
    })
    .catch(() => {
      if (!isCurrent()) return
      setStatus('unknown')
      trackLoginIfPending(false)
    })
    .finally(() => {
      if (isCurrent()) setRetrying(false)
    })
}

function navigateToTarget(navigate: ReturnType<typeof useNavigate>, target: string) {
  const next = new URL(target || '/', window.location.origin)
  void navigate(
    { pathname: next.pathname, search: next.search, hash: next.hash },
    { replace: true },
  )
}

export function useSessionCheck() {
  const [status, setStatus] = useState<AuthStatus>('loading')
  const [user, setUser] = useState<User | null>(null)
  const [retrying, setRetrying] = useState(false)
  const navigate = useNavigate()
  const sessionCheck = useRef(0)

  const checkSession = useCallback((afterSignIn?: () => void) => {
    const check = ++sessionCheck.current
    return runSessionCheck(
      () => check === sessionCheck.current,
      afterSignIn,
      setUser,
      setStatus,
      setRetrying,
    )
  }, [])

  useEffect(() => {
    if (shouldCheckSessionOnMount()) {
      void checkSession()
      return
    }
    appQueryClient.clear()
    settleSession({ authenticated: false }, undefined, setUser, setStatus)
  }, [checkSession])

  const completeOneTap: CompleteOneTap = useCallback(
    (target, isCurrent) =>
      checkSession(() => {
        if (isCurrent()) navigateToTarget(navigate, target)
      }),
    [checkSession, navigate],
  )

  const bumpSession = useCallback(() => {
    sessionCheck.current++
  }, [])

  const retrySession = useCallback(() => {
    setRetrying(true)
    void checkSession()
  }, [checkSession])

  return {
    status,
    user,
    setUser,
    setStatus,
    retrying,
    bumpSession,
    retrySession,
    completeOneTap,
    visitorOneTap: status === 'unauthenticated' ? completeOneTap : undefined,
  }
}
