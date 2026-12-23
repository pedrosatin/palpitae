import type { ReactNode } from 'react'
import styles from './GroupPicksTab.module.css'

export function PicksCardShell({ children }: { children: ReactNode }) {
  return <div className={styles.matchCard}>{children}</div>
}

export function PicksMatchHeader({
  home,
  middle,
  away,
}: {
  home: ReactNode
  middle: ReactNode
  away: ReactNode
}) {
  return (
    <div className={styles.matchHeader}>
      <span className={styles.team}>{home}</span>
      {middle}
      <span className={`${styles.team} ${styles.teamAway}`}>{away}</span>
    </div>
  )
}

export function PickRowShell({ self, children }: { self: boolean; children: ReactNode }) {
  return (
    <li className={`${styles.pickRow} ${self ? styles.pickRowSelf : ''}`}>{children}</li>
  )
}
