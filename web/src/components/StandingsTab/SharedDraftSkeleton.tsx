import { SkeletonRegion, SkeletonText } from '../Skeleton'
import styles from './StandingsTab.module.css'

const BAR_WIDTHS = ['12ch', '24ch', '20ch', '22ch', '18ch', '23ch', '19ch', '21ch']

export default function SharedDraftSkeleton() {
  return (
    <div className={styles.root}>
      <div className={styles.sharePlaceholder} aria-hidden="true" />
      <div className={styles.sharedShell}>
        <p className="sr-only" role="status">
          Carregando classificação...
        </p>
        <SkeletonRegion scope="simulacao-compartilhada" className={styles.sharedBars}>
          {BAR_WIDTHS.map((width) => (
            <SkeletonText key={width} width={width} />
          ))}
        </SkeletonRegion>
      </div>
    </div>
  )
}
