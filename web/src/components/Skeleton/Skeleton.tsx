import { useLayoutEffect, useState, type CSSProperties, type ReactNode } from 'react'
import styles from './Skeleton.module.css'

const HANDOFF_MS = 100
const run = { mounted: 0, startedAt: 0, endedAt: -Infinity }

function runStart() {
  const now = performance.now()
  const continues = run.mounted > 0 || now - run.endedAt < HANDOFF_MS
  return { startedAt: continues ? run.startedAt : now, elapsed: continues ? now - run.startedAt : 0 }
}

function useSkeletonClock() {
  const [clock] = useState(runStart)
  useLayoutEffect(() => {
    run.mounted++
    run.startedAt = clock.startedAt
    return () => {
      run.mounted--
      run.endedAt = performance.now()
    }
  }, [clock])
  return { '--skeleton-elapsed': `${Math.round(clock.elapsed)}ms` } as CSSProperties
}

export function SkeletonText({ width, text }: { width?: string; text?: string }) {
  return (
    <span className={styles.text} style={{ width }} data-text={text}>
      {text === undefined && <>&nbsp;</>}
    </span>
  )
}

export function SkeletonBlock({ className, children }: { className: string; children?: ReactNode }) {
  return <span className={`${className} ${styles.block}`}>{children}</span>
}

export function SkeletonRegion({
  label,
  className,
  children,
}: {
  label: string
  className?: string
  children: ReactNode
}) {
  const clock = useSkeletonClock()
  return (
    <div
      role="status"
      className={[styles.region, className].filter(Boolean).join(' ')}
      style={clock}
    >
      <span className="sr-only">{label}</span>
      <div aria-hidden="true" className={styles.content}>
        {children}
      </div>
      <span aria-hidden="true" className={styles.sheen} />
    </div>
  )
}
