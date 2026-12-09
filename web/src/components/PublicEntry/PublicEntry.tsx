import type { ReactNode } from 'react'
import styles from './PublicEntry.module.css'

export function PublicEntry({ children, testId }: { children: ReactNode; testId?: string }) {
  return (
    <div className={styles.root}>
      <header className={styles.bar}>
        <div className={styles.barInner}>
          <img src="/logo-text.svg" alt="Palpitae" className={styles.logo} />
        </div>
      </header>
      <main className={styles.body} data-testid={testId}>
        {children}
      </main>
    </div>
  )
}

export function DetailRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className={styles.detailRow}>
      <dt className={styles.detailLabel}>{label}</dt>
      <dd className={styles.detailValue}>{children}</dd>
    </div>
  )
}

export function ParticipantCount({ count }: { count: number }) {
  return <DetailRow label="Quem já está">{count === 1 ? '1 pessoa' : `${count} pessoas`}</DetailRow>
}

export function DetailsPlaceholder({ rows }: { rows: number }) {
  return (
    <div className={styles.placeholder} role="status" aria-label="Carregando grupo">
      <div className={styles.heading} aria-hidden="true">
        <span className={`${styles.notice} ${styles.placeholderBar}`} />
        <div className={`${styles.title} ${styles.titleAsync}`}>
          <span className={styles.placeholderBar} />
        </div>
      </div>
      <div className={styles.details} aria-hidden="true">
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} className={styles.detailRow}>
            <span className={styles.placeholderBar} />
          </div>
        ))}
      </div>
    </div>
  )
}
