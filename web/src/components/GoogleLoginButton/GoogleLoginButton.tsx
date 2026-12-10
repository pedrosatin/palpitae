import { useEffect, useState } from 'react'
import { markLoginStarted } from '../../analytics/funnel'
import { trackEvent } from '../../analytics/ga'
import { getSignupOrigin } from '../../analytics/signupOrigin'
import { buildAuthUrl } from '../../config'
import { googleLoginTarget } from '../../lib/loginRedirect'
import { prefetchImmediateLoginOptions, tryImmediatePasskeyLogin } from '../../lib/passkeys'
import type { CompleteOneTap } from '../PublicEntry/GoogleOneTap'
import styles from './GoogleLoginButton.module.css'

interface GoogleLoginButtonProps {
  label?: string
  redirect?: string
  onBeforeRedirect?: () => void
  quickPasskey?: boolean
  completeSignIn?: CompleteOneTap
}

export default function GoogleLoginButton({
  label = 'Entrar com Google',
  redirect,
  onBeforeRedirect,
  quickPasskey = false,
  completeSignIn,
}: GoogleLoginButtonProps) {
  const [busy, setBusy] = useState(false)
  const canQuickPasskey = quickPasskey && Boolean(completeSignIn)

  useEffect(() => {
    if (!canQuickPasskey) return
    prefetchImmediateLoginOptions()
  }, [canQuickPasskey])

  function goToGoogle() {
    trackEvent('click_login_google')
    markLoginStarted()
    onBeforeRedirect?.()
    const { pathname, search } = window.location
    const target = googleLoginTarget(pathname, search, redirect)
    const url = new URL(buildAuthUrl('/auth/google'), window.location.origin)
    if (target) url.searchParams.set('redirect', target)
    const origem = getSignupOrigin()
    if (origem) url.searchParams.set('origem', origem)
    window.location.href = url.toString()
  }

  async function handleClick() {
    if (busy) return
    if (!canQuickPasskey || !completeSignIn) {
      goToGoogle()
      return
    }

    setBusy(true)
    try {
      const result = await tryImmediatePasskeyLogin()
      if (result === 'ok') {
        trackEvent('passkey_quick_signin', { result: 'success' })
        markLoginStarted('passkey')
        onBeforeRedirect?.()
        const { pathname, search } = window.location
        const destination = googleLoginTarget(pathname, search, redirect)
        await completeSignIn(destination, () => true)
        setBusy(false)
        return
      }
      trackEvent('passkey_quick_signin', { result: 'fallback' })
      goToGoogle()
    } catch {
      setBusy(false)
    }
  }

  return (
    <button
      type="button"
      className={styles.button}
      onClick={() => void handleClick()}
      onPointerDown={() => {
        if (canQuickPasskey) prefetchImmediateLoginOptions()
      }}
      onFocus={() => {
        if (canQuickPasskey) prefetchImmediateLoginOptions()
      }}
      aria-label={label}
      disabled={busy}
    >
      <GoogleLogo className={styles.icon} />
      <span>{label}</span>
    </button>
  )
}

function GoogleLogo({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 48 48"
      aria-hidden="true"
      focusable="false"
    >
      <path
        fill="#EA4335"
        d="M24 9.5c3.15 0 5.65 1.08 7.7 2.87l5.74-5.74C33.97 3.5 29.3 1.5 24 1.5 15.26 1.5 7.88 6.96 4.6 14.64l6.72 5.22C12.98 13.66 17.99 9.5 24 9.5z"
      />
      <path
        fill="#4285F4"
        d="M46.5 24c0-1.6-.14-3.14-.4-4.63H24v9.25h12.7c-.55 2.9-2.2 5.35-4.7 7l6.72 5.22C42.5 37.02 46.5 30.96 46.5 24z"
      />
      <path
        fill="#FBBC05"
        d="M11.32 28.14A14.5 14.5 0 0 1 9.5 24c0-1.44.25-2.84.69-4.14L3.47 14.64A22.44 22.44 0 0 0 1.5 24c0 3.46.83 6.73 2.3 9.62l7.52-5.48z"
      />
      <path
        fill="#34A853"
        d="M24 46.5c5.83 0 10.74-1.93 14.32-5.25l-6.72-5.22C29.73 37.7 26.99 38.5 24 38.5c-6.01 0-11.02-4.16-12.68-9.76l-7.52 5.48C7.12 41.7 14.9 46.5 24 46.5z"
      />
    </svg>
  )
}
