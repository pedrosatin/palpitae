import type { ComponentProps, ReactNode } from 'react'
import { SkeletonBlock, SkeletonText } from '../Skeleton'
import styles from './LeaderboardTab.module.css'

export function RankingHead({
  round,
  provisional = false,
}: {
  round: string | null | undefined
  provisional?: boolean
}) {
  return (
    <thead>
      <tr>
        <th className={styles.thPos}>
          <span aria-hidden="true">#</span>
          <span className="sr-only">Posição</span>
        </th>
        <th className={styles.thName}>Nome</th>
        {round !== null && (
          <th className={styles.thRound}>
            {round !== undefined && (
              <>
                <span aria-hidden="true">{provisional ? `R${round}*` : `R${round}`}</span>
                <span className="sr-only">
                  {provisional
                    ? `Pontos provisórios na rodada ${round}`
                    : `Pontos na rodada ${round}`}
                </span>
              </>
            )}
          </th>
        )}
        <th className={styles.thPts}>
          <span aria-hidden="true">Pts</span>
          <span className="sr-only">Pontos</span>
        </th>
        <th className={styles.thExact}>
          <span aria-hidden="true">Exat.</span>
          <span className="sr-only">Placares exatos</span>
        </th>
      </tr>
    </thead>
  )
}

interface RankingRowProps extends Omit<ComponentProps<'tr'>, 'children'> {
  position: ReactNode
  identity: ReactNode
  round?: ReactNode
  points?: ReactNode
  exact?: ReactNode
}

export function RankingRow({ position, identity, round, points, exact, ...row }: RankingRowProps) {
  return (
    <tr {...row}>
      <td className={styles.tdPos}>{position}</td>
      <td className={styles.tdName}>
        <div className={styles.nameCell}>{identity}</div>
      </td>
      {round !== undefined && <td className={styles.tdRound}>{round}</td>}
      <td className={styles.tdPts}>{points}</td>
      <td className={styles.tdExact}>{exact}</td>
    </tr>
  )
}

const IDENTITY = (
  <>
    <SkeletonBlock className={`${styles.avatar} ${styles.placeholderAvatar}`} />
    <div className={styles.nameBody}>
      <span className={styles.nameLine}>
        <SkeletonText width="12ch" />
      </span>
    </div>
  </>
)

const VALUE = <SkeletonText width="2ch" />

export function PlaceholderTable({ rows, round }: { rows: number; round: null | undefined }) {
  return (
    <div className={styles.root} aria-hidden="true">
      <table className={styles.table}>
        <RankingHead round={round} />
        <tbody>
          {Array.from({ length: rows }, (_, index) => (
            <RankingRow
              key={index}
              position={index + 1}
              identity={IDENTITY}
              round={round === null ? undefined : VALUE}
              points={VALUE}
              exact={VALUE}
            />
          ))}
        </tbody>
      </table>
    </div>
  )
}
