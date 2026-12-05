import { useState, type ComponentProps, type ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import GoogleDataNotice from '../GoogleDataNotice'
import GoogleLoginButton from '../GoogleLoginButton'
import styles from './PublicEntry.module.css'

const EMBEDDED_APP = /\b(?:WhatsApp[\s/]|Instagram[\s/]|FBAN\/|FBAV\/|FB_IAB\/)/i
const ANDROID_WEBVIEW = /\bAndroid\b[^)]*;\s*wv\)/i
const ANDROID = /\bAndroid\b/i

export default function PublicGoogleLogin({
  children,
  ...props
}: ComponentProps<typeof GoogleLoginButton> & { children?: ReactNode }) {
  const { pathname, search, hash } = useLocation()
  const agent = typeof navigator === 'undefined' ? '' : navigator.userAgent
  const embedded = EMBEDDED_APP.test(agent) || ANDROID_WEBVIEW.test(agent)

  if (embedded) {
    return (
      <EmbeddedNotice
        path={`${pathname}${search}`}
        hash={hash}
        android={ANDROID.test(agent)}
      />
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

function EmbeddedNotice({ path, hash, android }: { path: string; hash: string; android: boolean }) {
  const [copy, setCopy] = useState<'idle' | 'done' | 'failed'>('idle')
  const url = `${window.location.origin}${path}${hash}`
  const intent = `intent://${window.location.host}${path}#Intent;scheme=https;S.browser_fallback_url=${encodeURIComponent(url)};end`

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(url)
      setCopy('done')
    } catch {
      setCopy('failed')
    }
  }

  return (
    <div className={styles.browserNotice}>
      <p>
        Para entrar com Google, abra esta página no navegador do celular. No menu deste app,
        escolha “Abrir no navegador” ou copie o link e cole no navegador.
      </p>
      <p className={styles.pageUrl}>{url}</p>
      {android && (
        <a className={styles.landingButton} href={intent}>
          Abrir no navegador
        </a>
      )}
      <button type="button" className={styles.copyButton} onClick={copyLink}>
        Copiar link
      </button>
      <p role="status">
        {copy === 'done' && 'Link copiado. Cole no navegador do celular.'}
        {copy === 'failed' && 'Não deu para copiar. Toque e segure o link acima para copiar.'}
      </p>
    </div>
  )
}
