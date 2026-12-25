import { useState } from 'react'
import { Link } from 'react-router-dom'
import ErrorState from '../../components/ErrorState'
import PasskeyLoginButton from '../../components/PasskeyLoginButton'
import { PublicEntry } from '../../components/PublicEntry/PublicEntry'
import PublicGoogleLogin from '../../components/PublicEntry/PublicGoogleLogin'
import type { CompleteOneTap } from '../../components/PublicEntry/GoogleOneTap'
import { trackEvent } from '../../analytics/ga'
import { useDocumentTitle } from '../../hooks/useDocumentTitle'
import { consumeLogoutUnconfirmed, consumeSessionExpired } from '../../lib/api'
import styles from '../../components/PublicEntry/PublicEntry.module.css'

const SESSION_EXPIRED_NOTICE = 'Sua sessão expirou. Entre novamente para continuar.'
const LOGOUT_UNCONFIRMED_NOTICE =
  'Não conseguimos confirmar no servidor o fim da sua sessão. Se este aparelho for compartilhado, entre de novo e use “Sair de todos os dispositivos” em Configurações.'

function consumeLoginNotice(): string | null {
  const logoutUnconfirmed = consumeLogoutUnconfirmed()
  const sessionExpired = consumeSessionExpired()
  if (logoutUnconfirmed) return LOGOUT_UNCONFIRMED_NOTICE
  return sessionExpired ? SESSION_EXPIRED_NOTICE : null
}

export default function LoginPage({
  completeOneTap,
  completePasskey,
}: {
  completeOneTap?: CompleteOneTap
  completePasskey?: CompleteOneTap
}) {
  useDocumentTitle('Entrar')

  const [notice] = useState(consumeLoginNotice)

  return (
    <PublicEntry>
      {notice && <ErrorState message={notice} />}

      <div className={styles.heading}>
        <h1 className={styles.title}>Bem-vindo ao Palpitae</h1>
        <p className={styles.notice}>Bolões de futebol com seus amigos</p>
      </div>

      <PublicGoogleLogin completeOneTap={completeOneTap}>
        <PasskeyLoginButton completeSignIn={completePasskey ?? completeOneTap} />
      </PublicGoogleLogin>

      <Link to="/" className={styles.landingLink} onClick={() => trackEvent('click_login_conheca')}>
        ← Conheça o Palpitae
      </Link>
    </PublicEntry>
  )
}
