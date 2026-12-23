import { SkeletonRegion } from '../Skeleton'
import { COMPACT_ROWS, compactShape } from './compactRows'
import styles from './LeaderboardTab.module.css'
import PeriodToggle from './PeriodToggle'
import { PlaceholderTable } from './RankingTable'

export default function CompactLeaderboardSkeleton({
  groupId,
  expectedRows = COMPACT_ROWS,
  expanded,
  showTurno,
}: {
  groupId: string
  expectedRows?: number
  expanded: boolean
  showTurno?: boolean
}) {
  const { rows, hasMore } = compactShape(expectedRows, expanded)
  return (
    <SkeletonRegion scope={`ranking:${groupId}`} className={styles.compactSkeleton}>
      {showTurno !== undefined && (
        <div className={styles.periodNav}>
          <PeriodToggle showTurno={showTurno} viewKind="temporada" onKind={() => {}} />
        </div>
      )}
      <PlaceholderTable rows={rows} round={undefined} />
      {hasMore && <div className={styles.placeholderMore} />}
      <p className={styles.rulesNote}>
        <span>&nbsp;</span>
      </p>
    </SkeletonRegion>
  )
}
