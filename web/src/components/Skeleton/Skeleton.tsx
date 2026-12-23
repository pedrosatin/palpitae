import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import styles from './Skeleton.module.css'

const HANDOFF_MS = 100
type Run = {
  mounted: number
  startedAt: number
  endedAt: number
  expiry?: ReturnType<typeof setTimeout>
}
const runs = new Map<string, Run>()

function runStart(scope: string) {
  const now = performance.now()
  const run = runs.get(scope)
  const continues = run !== undefined && (run.mounted > 0 || now - run.endedAt < HANDOFF_MS)
  const startedAt = continues ? run.startedAt : now
  return { startedAt, renderedAt: now, elapsed: Math.round(now - startedAt) }
}

function useSkeletonClock(scope: string) {
  const [clock] = useState(() => runStart(scope))
  const regionRef = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const region = regionRef.current
    if (!region || typeof region.getAnimations !== 'function') return
    const sweep = region.lastElementChild?.getAnimations({ subtree: true }) ?? []
    for (const animation of [...region.getAnimations(), ...sweep]) {
      animation.startTime = clock.renderedAt
    }
  }, [clock])
  useLayoutEffect(() => {
    const run: Run = runs.get(scope) ?? { mounted: 0, startedAt: clock.startedAt, endedAt: 0 }
    clearTimeout(run.expiry)
    run.mounted++
    run.startedAt = clock.startedAt
    runs.set(scope, run)
    return () => {
      run.mounted--
      run.endedAt = performance.now()
      clearTimeout(run.expiry)
      run.expiry = setTimeout(() => {
        if (run.mounted === 0) runs.delete(scope)
      }, HANDOFF_MS)
    }
  }, [scope, clock])
  const style = { '--skeleton-elapsed': `${clock.elapsed}ms` } as CSSProperties
  return { regionRef, style }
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

type SkeletonRegionProps = {
  scope: string
  label?: string
  named?: boolean
  className?: string
  children: ReactNode
}

function ScopedRegion({ scope, label, named, className, children }: SkeletonRegionProps) {
  const { regionRef, style } = useSkeletonClock(scope)
  return (
    <div
      ref={regionRef}
      role={label ? 'status' : undefined}
      aria-label={named ? label : undefined}
      className={[styles.region, className].filter(Boolean).join(' ')}
      style={style}
    >
      {label && <span className="sr-only">{label}</span>}
      <div aria-hidden="true" inert className={styles.content}>
        {children}
      </div>
      <span aria-hidden="true" className={styles.sheen} />
    </div>
  )
}

export function SkeletonRegion(props: SkeletonRegionProps) {
  return <ScopedRegion key={props.scope} {...props} />
}
