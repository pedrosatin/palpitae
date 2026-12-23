import type { ReactNode } from 'react'
import styles from './GroupPicksTab.module.css'

export function PicksCardShell({
  home,
  middle,
  away,
  children,
}: {
  home: ReactNode
  middle: ReactNode
  away: ReactNode
  children: ReactNode
}) {
  return (
    <div className={styles.matchCard}>
      <div className={styles.matchHeader}>
        <span className={styles.team}>{home}</span>
        {middle}
        <span className={`${styles.team} ${styles.teamAway}`}>{away}</span>
      </div>
      {children}
    </div>
  )
}

export function PickRowShell({ self, children }: { self: boolean; children: ReactNode }) {
  return (
    <li className={`${styles.pickRow} ${self ? styles.pickRowSelf : ''}`}>{children}</li>
  )
}
