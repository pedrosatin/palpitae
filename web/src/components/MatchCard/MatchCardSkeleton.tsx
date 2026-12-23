import { SkeletonBlock, SkeletonText } from '../Skeleton'
import crest from '../TeamCrest/TeamCrest.module.css'
import styles from './MatchCard.module.css'
import MatchTeamsRow from './MatchTeamsRow'

function CrestSkeleton() {
  return <SkeletonBlock className={`${crest.fallback} ${crest.md}`} />
}

function NameSkeleton({ width }: { width: string }) {
  return (
    <span className={styles.teamName}>
      <SkeletonText width={width} />
    </span>
  )
}

function StepperSkeleton() {
  return (
    <SkeletonBlock className={styles.stepper}>
      <span className={styles.stepBtn} />
    </SkeletonBlock>
  )
}

export default function MatchCardSkeleton({ homeWidth, awayWidth }: { homeWidth: string; awayWidth: string }) {
  return (
    <div className={styles.card}>
      <MatchTeamsRow
        home={
          <>
            <CrestSkeleton />
            <NameSkeleton width={homeWidth} />
          </>
        }
        when={
          <span className={styles.whenCell}>
            <span className={styles.when}>
              <SkeletonText text="00:00" />
            </span>
          </span>
        }
        away={
          <>
            <NameSkeleton width={awayWidth} />
            <CrestSkeleton />
          </>
        }
      />
      <div className={styles.inputRow}>
        <StepperSkeleton />
        <span className={styles.status}>
          <SkeletonText width="8ch" />
        </span>
        <StepperSkeleton />
      </div>
    </div>
  )
}
