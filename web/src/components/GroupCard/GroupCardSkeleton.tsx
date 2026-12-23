import Button from '../Button'
import { SkeletonText } from '../Skeleton'
import styles from './GroupCard.module.css'
import GroupRowBody from './GroupRowBody'
import SkeletonLines from './SkeletonLines'

const NAME_WIDTHS = ['18ch', '13ch', '21ch']
const SUMMARY_WIDTHS = ['30ch', '18ch']

export default function GroupCardSkeleton({
  index,
  summaryLines,
  statusLines = 0,
  pending = false,
  share = false,
}: {
  index: number
  summaryLines: number
  statusLines?: number
  pending?: boolean
  share?: boolean
}) {
  return (
    <li className={styles.row}>
      <div className={styles.groupLink}>
        <GroupRowBody
          aside={
            pending && (
              <span className={styles.pending}>
                <SkeletonText text="faltam 10" />
              </span>
            )
          }
        >
          <h3 className={styles.name}>
            <SkeletonText width={NAME_WIDTHS[index % NAME_WIDTHS.length]} />
          </h3>
          <SkeletonLines className={styles.summary} count={summaryLines} widths={SUMMARY_WIDTHS} />
          {statusLines > 0 && (
            <SkeletonLines className={styles.summary} count={statusLines} widths={SUMMARY_WIDTHS} />
          )}
        </GroupRowBody>
      </div>
      {share && (
        <Button variant="ghost" className={styles.shareButton} disabled tabIndex={-1}>
          <SkeletonText text="Compartilhar resultado" />
        </Button>
      )}
    </li>
  )
}
