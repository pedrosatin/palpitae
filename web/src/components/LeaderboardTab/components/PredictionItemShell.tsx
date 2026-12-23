import type { ReactNode } from 'react'
import styles from '../LeaderboardTab.module.css'

interface PredictionItemShellProps {
  home: ReactNode
  away: ReactNode
  children: ReactNode
}

export function PredictionItemShell({ home, away, children }: PredictionItemShellProps) {
  return (
    <li className={styles.predItem}>
      <div className={styles.predMatch}>
        <span className={styles.predTeam}>{home}</span>
        <span className={styles.predVs}>×</span>
        <span className={`${styles.predTeam} ${styles.predTeamAway}`}>{away}</span>
      </div>
      {children}
    </li>
  )
}
