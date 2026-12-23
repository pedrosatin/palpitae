import type { ReactNode } from 'react'
import { trackEvent } from '../../analytics/ga'
import styles from './GroupDetailPage.module.css'

export default function GroupHeaderFrame({
  children,
  busy,
}: {
  children: ReactNode
  busy?: boolean
}) {
  return (
    <header className={styles.groupHeader} aria-busy={busy || undefined}>
      <div className={styles.groupBar}>
        <a
          href="/"
          className={styles.groupHome}
          aria-label="Palpitaê: voltar aos grupos"
          onClick={() => trackEvent('click_header_logo')}
        >
          <img src="/Icon.svg" alt="" width="32" height="32" />
        </a>
        {children}
      </div>
    </header>
  )
}
