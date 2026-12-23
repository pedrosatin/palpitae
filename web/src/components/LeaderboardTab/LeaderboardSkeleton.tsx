import { SkeletonBlock, SkeletonRegion, SkeletonText, skeletonCount } from '../Skeleton'
import styles from './LeaderboardTab.module.css'
import PeriodToggle from './PeriodToggle'
import { PlaceholderTable } from './RankingTable'

const SKELETON_ROWS = 8
const MAX_SKELETON_ROWS = 14

const SKELETON_IDENTITY = (
  <>
    <SkeletonBlock className={`${styles.avatar} ${styles.placeholderAvatar}`} />
    <div className={styles.nameBody}>
      <span className={styles.nameLine}>
        <SkeletonText width="12ch" />
      </span>
    </div>
  </>
)

export default function LeaderboardSkeleton({
  groupId,
  expectedRows,
  showTurno,
  label = 'Carregando classificação...',
}: {
  groupId: string
  expectedRows?: number
  showTurno?: boolean
  label?: string
}) {
  return (
    <SkeletonRegion scope={`ranking:${groupId}`} label={label}>
      {showTurno !== undefined && (
        <div className={styles.periodNav}>
          <PeriodToggle showTurno={showTurno} viewKind="temporada" onKind={() => {}} />
        </div>
      )}
      <PlaceholderTable
        rows={skeletonCount(expectedRows, SKELETON_ROWS, MAX_SKELETON_ROWS)}
        round={undefined}
        identity={SKELETON_IDENTITY}
        value={<SkeletonText width="2ch" />}
      />
    </SkeletonRegion>
  )
}
