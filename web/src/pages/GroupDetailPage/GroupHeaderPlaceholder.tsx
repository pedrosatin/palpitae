import { SkeletonRegion, SkeletonText } from '../../components/Skeleton'
import styles from './GroupDetailPage.module.css'
import GroupHeaderFrame from './GroupHeaderFrame'

export default function GroupHeaderPlaceholder({ groupId }: { groupId: string }) {
  return (
    <GroupHeaderFrame busy>
      <SkeletonRegion scope={`cabecalho:${groupId}`} className={styles.groupMetaLoading}>
        <div className={styles.groupName}>
          <SkeletonText width="12ch" />
        </div>
        <div className={styles.competition}>
          <SkeletonText width="26ch" />
        </div>
      </SkeletonRegion>
      <div className={styles.tabs} aria-hidden="true" />
    </GroupHeaderFrame>
  )
}
