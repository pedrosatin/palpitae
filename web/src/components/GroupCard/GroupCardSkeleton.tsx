import Button from '../Button'
import { SkeletonText } from '../Skeleton'
import styles from './GroupCard.module.css'
import GroupRowBody from './GroupRowBody'

const NAME_WIDTHS = ['18ch', '13ch', '21ch']
const LINE_WIDTHS = ['30ch', '18ch']

function Lines({ count }: { count: number }) {
  return (
    <p className={styles.summary}>
      {Array.from({ length: count }, (_, line) => (
        <span key={line}>
          {line > 0 && <br />}
          <SkeletonText width={LINE_WIDTHS[line % LINE_WIDTHS.length]} />
        </span>
      ))}
    </p>
  )
}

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
          <Lines count={summaryLines} />
          {statusLines > 0 && <Lines count={statusLines} />}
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
