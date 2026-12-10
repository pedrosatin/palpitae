import { useState } from 'react'
import { useLocation } from 'react-router-dom'
import { markLoginStarted } from '../../analytics/funnel'
import { trackEvent } from '../../analytics/ga'
import { googleLoginTarget } from '../../lib/loginRedirect'
import { loginWithPasskey, passkeysSupported } from '../../lib/passkeys'
import type { CompleteOneTap } from '../PublicEntry/GoogleOneTap'
import styles from './PasskeyLoginButton.module.css'

interface PasskeyLoginButtonProps {
  completeSignIn?: CompleteOneTap
  redirect?: string
  onBeforeRedirect?: () => void
}

export default function PasskeyLoginButton({
  completeSignIn,
  redirect,
  onBeforeRedirect,
}: PasskeyLoginButtonProps) {
  const { pathname, search } = useLocation()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  if (!passkeysSupported()) return null

  async function handleClick() {
    if (busy || !completeSignIn) return
    setBusy(true)
    setError(null)
    trackEvent('click_login_passkey')
    try {
      const result = await loginWithPasskey()
      if (result === 'cancelled') return
      if (result !== 'ok') {
        setError('Não foi possível entrar com a passkey. Tente de novo ou use o Google.')
        return
      }
      markLoginStarted('passkey')
      onBeforeRedirect?.()
      const destination = googleLoginTarget(pathname, search, redirect)
      await completeSignIn(destination, () => true)
    } catch {
      setError('Não foi possível entrar com a passkey. Tente de novo ou use o Google.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className={styles.root}>
      <button
        type="button"
        className={styles.button}
        onClick={() => void handleClick()}
        disabled={busy || !completeSignIn}
      >
        {busy ? 'Abrindo passkey…' : 'Entrar com passkey'}
      </button>
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
    </div>
  )
}
