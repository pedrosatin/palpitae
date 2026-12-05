import type { ComponentProps, ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import GoogleDataNotice from '../GoogleDataNotice'
import GoogleLoginButton from '../GoogleLoginButton'
import styles from './PublicEntry.module.css'

const EMBEDDED_APP = /\b(?:WhatsApp[\s/]|Instagram[\s/]|FBAN\/|FBAV\/|FB_IAB\/)/i
const ANDROID_WEBVIEW = /\bAndroid\b[^)]*;\s*wv\)/i

export default function PublicGoogleLogin({
  children,
  ...props
}: ComponentProps<typeof GoogleLoginButton> & { children?: ReactNode }) {
  const { pathname, search, hash } = useLocation()
  const agent = typeof navigator === 'undefined' ? '' : navigator.userAgent
  const embedded = EMBEDDED_APP.test(agent) || ANDROID_WEBVIEW.test(agent)

  if (embedded) {
    return (
      <div className={styles.browserNotice}>
        <p>
          Para entrar com Google, abra esta página no navegador do celular. No menu deste app,
          escolha “Abrir no navegador” ou copie o link abaixo.
        </p>
        <a className={styles.landingLink} href={`${pathname}${search}${hash}`}>
          Link desta página
        </a>
      </div>
    )
  }

  return (
    <>
      <GoogleDataNotice />
      <div className={styles.googleAction}>
        <GoogleLoginButton {...props} />
      </div>
      {children}
    </>
  )
}
