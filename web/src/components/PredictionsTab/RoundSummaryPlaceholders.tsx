import { SkeletonBlock, SkeletonRegion, SkeletonText } from '../Skeleton'
import styles from './RoundSummary.module.css'

export function GroupLinesPlaceholder({ groupId }: { groupId: string }) {
  return (
    <SkeletonRegion
      scope={`resumo:${groupId}`}
      label="Carregando resumo da rodada..."
      className={styles.placeholderLines}
    >
      <p className={`${styles.line} ${styles.placement}`} aria-hidden="true">
        <span className={styles.placeholderText}>
          <SkeletonText width="100%" />
        </span>
      </p>
      <p className={styles.line} aria-hidden="true">
        <span className={`${styles.placeholderText} ${styles.placeholderTextLong}`}>
          <SkeletonText width="100%" />
        </span>
        <span className={`${styles.placeholderText} ${styles.placeholderTextWrap}`}>
          <SkeletonText width="100%" />
        </span>
      </p>
    </SkeletonRegion>
  )
}

export function ShareButtonPlaceholder({ groupId }: { groupId: string }) {
  return (
    <SkeletonRegion scope={`resumo:${groupId}`}>
      <SkeletonBlock className={styles.placeholderShare} />
    </SkeletonRegion>
  )
}
