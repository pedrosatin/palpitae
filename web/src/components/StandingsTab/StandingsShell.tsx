import type { ReactNode } from 'react'
import styles from './StandingsTab.module.css'

export function StandingsShell({ group, children }: { group?: string; children: ReactNode }) {
  const label = group ? `Classificação: ${group}` : 'Classificação'
  return (
    <div
      className={styles.tableWrap}
      {...(group !== undefined && { role: 'region', 'aria-label': label, tabIndex: 0 })}
    >
      <table className={styles.table}>
        <thead>
          <tr>
            <th className={styles.colPos}>#</th>
            <th className={styles.colCrest} aria-hidden="true"></th>
            <th className={styles.colTeam}>Time</th>
            <th className={styles.num} title="Pontos">
              P
            </th>
            <th className={styles.num} title="Jogos">
              J
            </th>
            <th className={styles.num} title="Vitórias">
              V
            </th>
            <th className={styles.num} title="Empates">
              E
            </th>
            <th className={styles.num} title="Derrotas">
              D
            </th>
            <th className={`${styles.num} ${styles.extra}`} title="Gols pró">
              GP
            </th>
            <th className={`${styles.num} ${styles.extra}`} title="Gols contra">
              GC
            </th>
            <th className={`${styles.num} ${styles.extra}`} title="Saldo de gols">
              SG
            </th>
            <th
              className={`${styles.colForm} ${styles.extra}`}
              title="Resultados dos últimos 4 jogos"
            >
              Últimas 4
            </th>
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  )
}
