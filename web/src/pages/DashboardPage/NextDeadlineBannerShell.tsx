import type { ReactNode } from 'react'
import styles from './NextDeadlineBanner.module.css'

export default function NextDeadlineBannerShell({
  kind,
  children,
  action,
}: {
  kind: 'pending' | 'clear'
  children: ReactNode
  action?: ReactNode
}) {
  return (
    <section className={styles.banner} data-kind={kind} aria-label="Próximo prazo">
      <div className={styles.text}>{children}</div>
      {action}
    </section>
  )
}
