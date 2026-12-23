import type { ReactNode } from 'react'
import styles from './MatchCard.module.css'

export default function MatchTeamsRow({
  home,
  when,
  away,
}: {
  home: ReactNode
  when: ReactNode
  away: ReactNode
}) {
  return (
    <div className={styles.matchRow}>
      <div className={styles.team}>{home}</div>
      {when}
      <div className={`${styles.team} ${styles.teamAway}`}>{away}</div>
    </div>
  )
}
