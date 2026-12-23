import PredictionsSkeleton from '../../components/PredictionsTab/PredictionsSkeleton'
import styles from './GroupDetailPage.module.css'
import { useExpectedPreseason } from './preseasonShape'
import type { Tab } from './types'

type GroupLoadingProps = {
  groupId: string
  userId: string
  tab: Tab
  rankingColumn: boolean
}

export default function GroupLoading({ groupId, userId, tab, rankingColumn }: GroupLoadingProps) {
  const expectsPreseason = useExpectedPreseason(groupId, userId)
  if (tab !== 'predictions' || expectsPreseason) {
    return <p className={styles.loadingText}>Carregando grupo...</p>
  }
  return (
    <div className={styles.tabContent}>
      <div className={rankingColumn ? styles.withRanking : undefined}>
        <div className={styles.mainColumn}>
          <PredictionsSkeleton groupId={groupId} userId={userId} label="Carregando grupo..." />
        </div>
      </div>
    </div>
  )
}
