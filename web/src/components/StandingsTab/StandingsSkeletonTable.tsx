import { SkeletonBlock, SkeletonText } from '../Skeleton'
import crest from '../TeamCrest/TeamCrest.module.css'
import { StandingsShell } from './StandingsShell'
import styles from './StandingsTab.module.css'

const TEAM_WIDTHS = ['9ch', '7ch', '11ch', '8ch', '10ch']
const STATS = ['p', 'j', 'v', 'e', 'd']
const EXTRA_STATS = ['gp', 'gc', 'sg']

export default function StandingsSkeletonTable({
  teams,
  group,
}: {
  teams: number
  group: boolean
}) {
  return (
    <div className={styles.group}>
      {group ? (
        <div className={styles.groupHeader}>
          <SkeletonText text="Grupo A" />
          <span className={styles.groupHint}>
            <SkeletonText text="ver jogos" />
          </span>
        </div>
      ) : (
        <div className={`${styles.groupHeader} ${styles.groupHeaderStatic}`}>
          <span>
            <SkeletonText text="Classificação" />
          </span>
        </div>
      )}
      <StandingsShell>
        {Array.from({ length: teams }, (_, index) => (
          <tr key={index}>
            <td className={styles.colPos}>{index + 1}</td>
            <td className={styles.colCrest}>
              <SkeletonBlock className={`${crest.fallback} ${crest.sm}`} />
            </td>
            <td className={styles.colTeam}>
              <SkeletonText width={TEAM_WIDTHS[index % TEAM_WIDTHS.length]} />
            </td>
            {STATS.map((stat) => (
              <td key={stat}>
                <SkeletonText width="1ch" />
              </td>
            ))}
            {EXTRA_STATS.map((stat) => (
              <td key={stat} className={styles.extra}>
                <SkeletonText width="1ch" />
              </td>
            ))}
            <td aria-hidden="true" className={`${styles.colForm} ${styles.extra}`} />
          </tr>
        ))}
      </StandingsShell>
    </div>
  )
}
