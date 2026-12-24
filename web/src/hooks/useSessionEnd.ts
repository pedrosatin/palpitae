import { useCallback, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { clearSignupAttribution } from '../analytics/signupOrigin'
import { buildApiUrl } from '../config'
import { clearSessionExpired, notifyLogoutUnconfirmed, SESSION_EXPIRED_EVENT } from '../lib/api'
import { clearUserStorage } from '../lib/clearUserStorage'
import { suppressOneTapAutoSelect } from '../lib/oneTapPreference'
import { appQueryClient } from '../lib/queryClient'
import type { AuthStatus } from './useSessionCheck'
import type { User } from '../types'

export function useSessionEnd({
  bumpSession,
  setUser,
  setStatus,
}: {
  bumpSession: () => void
  setUser: (user: User | null) => void
  setStatus: (status: AuthStatus) => void
}) {
  const navigate = useNavigate()

  const endSession = useCallback(
    ({
      clearDrafts = false,
      beforeLeave,
    }: { clearDrafts?: boolean; beforeLeave?: () => void } = {}) => {
      bumpSession()
      if (clearDrafts) {
        clearUserStorage()
        clearSessionExpired()
      }
      appQueryClient.clear()
      beforeLeave?.()
      setUser(null)
      setStatus('unauthenticated')
    },
    [bumpSession, setUser, setStatus],
  )

  useEffect(() => {
    const onExpired = () => endSession()
    window.addEventListener(SESSION_EXPIRED_EVENT, onExpired)
    return () => window.removeEventListener(SESSION_EXPIRED_EVENT, onExpired)
  }, [endSession])

  const handleLogout = useCallback(() => {
    suppressOneTapAutoSelect()
    clearSignupAttribution()
    void fetch(buildApiUrl('/auth/logout'), {
      method: 'POST',
      credentials: 'include',
    })
      .then(
        (res) => res.ok,
        () => false,
      )
      .then((confirmed) => {
        endSession({
          clearDrafts: true,
          beforeLeave: confirmed
            ? undefined
            : () => {
                notifyLogoutUnconfirmed()
                void navigate('/entrar', { replace: true })
              },
        })
      })
  }, [endSession, navigate])

  const handleLoggedOutEverywhere = useCallback(() => {
    suppressOneTapAutoSelect()
    clearSignupAttribution()
    endSession({ clearDrafts: true })
  }, [endSession])

  return { handleLogout, handleLoggedOutEverywhere }
}
