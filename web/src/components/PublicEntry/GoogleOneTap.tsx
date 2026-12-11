import { useEffect, useEffectEvent } from 'react'
import { markLoginStarted } from '../../analytics/funnel'
import { getSignupOrigin } from '../../analytics/signupOrigin'
import { buildApiUrl } from '../../config'
import { oneTapAutoSelectAllowed } from '../../lib/oneTapPreference'

interface GoogleIdentity {
  initialize(options: {
    client_id: string
    nonce: string
    callback: (response: { credential: string }) => void
    auto_select: boolean
    context: 'signin' | 'use'
    cancel_on_tap_outside: boolean
    itp_support: boolean
  }): void
  prompt(): void
  cancel(): void
}

declare global {
  interface Window {
    google?: { accounts: { id: GoogleIdentity } }
  }
}

let gis: Promise<GoogleIdentity> | undefined

function loadGoogleIdentity(): Promise<GoogleIdentity> {
  if (window.google?.accounts.id) return Promise.resolve(window.google.accounts.id)
  return (gis ??= new Promise<GoogleIdentity>((resolve, reject) => {
    const script = document.createElement('script')
    script.src = 'https://accounts.google.com/gsi/client'
    script.async = true
    script.onload = () => {
      const identity = window.google?.accounts.id
      if (identity) resolve(identity)
      else reject(new Error('GIS indisponível'))
    }
    script.onerror = () => reject(new Error('GIS indisponível'))
    document.head.append(script)
  }).catch((error: unknown) => {
    gis = undefined
    throw error
  }))
}

export type CompleteOneTap = (destination: string, isCurrent: () => boolean) => Promise<void>

interface GoogleOneTapProps {
  destination: string
  context: 'signin' | 'use'
  completeOneTap: CompleteOneTap
  onBeforeRedirect?: () => void
  onConflict: () => void
}

const ONE_TAP_PATH = '/auth/google/one-tap'

export default function GoogleOneTap({
  destination,
  context,
  completeOneTap,
  onBeforeRedirect,
  onConflict,
}: GoogleOneTapProps) {
  const onCredential = useEffectEvent(async (credential: string, isCurrent: () => boolean) => {
    const res = await fetch(buildApiUrl(ONE_TAP_PATH), {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ credential, origem: getSignupOrigin() || undefined }),
    })
    if (res.status === 409) {
      if (isCurrent()) onConflict()
      return 'conflict'
    }
    if (!res.ok) return 'failed'

    if (isCurrent()) onBeforeRedirect?.()
    markLoginStarted('google_onetap')
    await completeOneTap(destination, isCurrent)
    return 'ok'
  })

  useEffect(() => {
    if (!('IdentityCredential' in window)) return
    const controller = new AbortController()
    let active = true
    let submitting = false
    let retried = false
    let initialized: GoogleIdentity | undefined

    function retryOnce() {
      submitting = false
      if (!active || retried) return
      retried = true
      void prompt(false).catch(() => {})
    }

    async function prompt(autoSelect = oneTapAutoSelectAllowed()) {
      const identity = await loadGoogleIdentity()
      if (!active) return
      const response = await fetch(buildApiUrl(ONE_TAP_PATH), {
        credentials: 'include',
        signal: controller.signal,
      })
      if (!response.ok || !active) return
      const { clientId, nonce } = (await response.json()) as { clientId: string; nonce: string }
      if (!active) return

      identity.initialize({
        client_id: clientId,
        nonce,
        callback: ({ credential }) => {
          if (!active || submitting) return
          submitting = true
          void onCredential(credential, () => active)
            .catch(() => 'failed' as const)
            .then((result) => {
              if (result === 'failed') retryOnce()
            })
        },
        auto_select: autoSelect,
        context,
        cancel_on_tap_outside: true,
        itp_support: false,
      })
      initialized = identity
      identity.prompt()
    }

    void prompt().catch(() => {})
    return () => {
      active = false
      controller.abort()
      initialized?.cancel()
    }
  }, [context, destination])

  return null
}
