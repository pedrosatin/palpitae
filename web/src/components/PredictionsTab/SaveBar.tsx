import { useEffect, useRef } from 'react'
import Button from '../Button'
import Collapse from '../Collapse'
import PredictionsReplicateBar from './PredictionsReplicateBar'
import type { usePredictionsTab } from './usePredictionsTab'
import styles from './SaveBar.module.css'

type SaveBarProps = Pick<
  ReturnType<typeof usePredictionsTab>,
  | 'replicating'
  | 'replicateFeedback'
  | 'canRetryReplicate'
  | 'retryReplicate'
  | 'replicateTargets'
  | 'replicateOverflow'
  | 'replicateEnabled'
  | 'handleReplicateToggle'
  | 'hasOpenMatch'
  | 'bulkError'
  | 'savedAll'
  | 'saveState'
  | 'handleSaveAll'
> & {
  roundKey?: string
  onHeightChange?: (height: number) => void
}

export default function SaveBar({
  replicating,
  replicateFeedback,
  canRetryReplicate,
  retryReplicate,
  replicateTargets,
  replicateOverflow,
  replicateEnabled,
  handleReplicateToggle,
  hasOpenMatch,
  bulkError,
  savedAll,
  saveState,
  handleSaveAll,
  roundKey = '',
  onHeightChange,
}: SaveBarProps) {
  const barRef = useRef<HTMLDivElement>(null)
  const onHeightChangeRef = useRef(onHeightChange)
  onHeightChangeRef.current = onHeightChange

  const lastRoundRef = useRef(roundKey)
  const lastStatusRef = useRef({
    replicating,
    replicateFeedback,
    canRetryReplicate,
  })
  const lastBulkErrorRef = useRef<string | null>(bulkError)

  if (lastRoundRef.current !== roundKey) {
    lastRoundRef.current = roundKey
    lastStatusRef.current = { replicating: false, replicateFeedback: [], canRetryReplicate: false }
    lastBulkErrorRef.current = null
  }

  const hasStatus = replicating || replicateFeedback.length > 0 || canRetryReplicate
  if (hasStatus) {
    lastStatusRef.current = { replicating, replicateFeedback, canRetryReplicate }
  }
  if (bulkError) {
    lastBulkErrorRef.current = bulkError
  }

  useEffect(() => {
    const bar = barRef.current
    if (!bar) return
    const report = () => {
      const height = bar.offsetHeight
      if (height > 0) onHeightChangeRef.current?.(height)
    }
    report()
    if (typeof ResizeObserver === 'undefined') return () => onHeightChangeRef.current?.(0)
    const observer = new ResizeObserver(report)
    observer.observe(bar)
    return () => {
      observer.disconnect()
      onHeightChangeRef.current?.(0)
    }
  }, [])

  const statusSnapshot = hasStatus
    ? { replicating, replicateFeedback, canRetryReplicate }
    : lastStatusRef.current
  const statusResizeKey = `${statusSnapshot.replicating ? '1' : '0'}:${statusSnapshot.replicateFeedback.map((f) => f.id).join(',')}:${statusSnapshot.canRetryReplicate ? '1' : '0'}`
  const displayedBulkError = bulkError ?? lastBulkErrorRef.current

  return (
    <div ref={barRef} className={styles.bar} data-save-bar>
      <div className={styles.status} aria-live="polite">
        <Collapse
          key={`status-${roundKey}`}
          open={hasStatus}
          resizeKey={statusResizeKey}
          className={styles.collapse}
        >
          <div className={styles.statusInner}>
            {statusSnapshot.replicating && (
              <span className={styles.info}>Aplicando nos outros grupos...</span>
            )}
            {statusSnapshot.replicateFeedback.map((f) => (
              <span key={f.id} className={f.ok ? styles.success : styles.error}>
                {f.message}
              </span>
            ))}
            {statusSnapshot.canRetryReplicate && (
              <button type="button" className={styles.retryLink} onClick={retryReplicate}>
                Tentar de novo
              </button>
            )}
          </div>
        </Collapse>
      </div>
      <Collapse key={`error-${roundKey}`} open={Boolean(bulkError)} className={styles.collapse}>
        {displayedBulkError && (
          <p role="alert" className={styles.error}>
            {displayedBulkError}
          </p>
        )}
      </Collapse>
      {hasOpenMatch && (
        <PredictionsReplicateBar
          {...{ replicateTargets, replicateOverflow, replicateEnabled, handleReplicateToggle }}
        />
      )}
      <Button
        className={`${styles.button} ${savedAll && saveState.done ? styles.buttonSaved : ''}`}
        onClick={handleSaveAll}
        disabled={!saveState.canSave}
      >
        {saveState.label}
      </Button>
      <span className="sr-only" aria-live="polite">
        {saveState.saving ? 'Salvando palpites...' : ''}
      </span>
    </div>
  )
}
