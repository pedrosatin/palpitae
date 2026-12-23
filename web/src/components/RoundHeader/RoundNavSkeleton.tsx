import Button from '../Button'
import { ChevronLeftIcon, ChevronRightIcon } from '../Icons/Icons'
import { SkeletonText } from '../Skeleton'
import shared from '../tab-shared.module.css'
import styles from './RoundNavSkeleton.module.css'

export default function RoundNavSkeleton({ className }: { className?: string }) {
  return (
    <div
      className={[shared.roundNav, className, shared.compactNav].filter(Boolean).join(' ')}
    >
      <Button variant="outline" className={shared.navBtn} disabled tabIndex={-1}>
        <ChevronLeftIcon />
        <span className={shared.navBtnLabel}>Anterior</span>
      </Button>
      <span className={`${shared.roundSelect} ${styles.centered}`}>
        <SkeletonText width="9ch" />
      </span>
      <Button variant="outline" className={shared.navBtn} disabled tabIndex={-1}>
        <span className={shared.navBtnLabel}>Próxima</span>
        <ChevronRightIcon />
      </Button>
    </div>
  )
}
