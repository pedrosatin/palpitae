import type { ReactNode } from 'react'
import styles from './PasskeyOfferCard.module.css'

export default function PasskeyOfferShell({
  children,
  actions,
}: {
  children: ReactNode
  actions: ReactNode
}) {
  return (
    <section className={styles.card} aria-label="Entrar mais rápido neste aparelho">
      <div className={styles.text}>{children}</div>
      <div className={styles.actions}>{actions}</div>
    </section>
  )
}
