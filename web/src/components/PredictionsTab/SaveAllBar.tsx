import { useEffect, useRef } from 'react'
import Button from '../Button'
import Collapse from '../Collapse'
import type { usePredictionsTab } from './usePredictionsTab'
import styles from './PredictionsTab.module.css'
import StableLabel from '../StableLabel'

type SaveAllProps = Pick<
  ReturnType<typeof usePredictionsTab>,
  | 'showSaveBar'
  | 'replicating'
  | 'replicateFeedback'
  | 'canRetryReplicate'
  | 'retryReplicate'
  | 'bulkError'
  | 'savedAll'
  | 'handleSaveAll'
  | 'pendingCount'
  | 'savingAll'
> & {
  roundKey?: string
  onHeightChange?: (height: number) => void
}

function saveAllLabel(savingAll: boolean, savedAll: boolean, pendingCount: number) {
  if (savingAll) return 'Salvando...'
  if (savedAll) return 'Tudo salvo!'
  if (pendingCount > 0) return `Salvar todos (${pendingCount})`
  return 'Salvar todos'
}

export default function SaveAllBar({
  showSaveBar,
  replicating,
  replicateFeedback,
  canRetryReplicate,
  retryReplicate,
  bulkError,
  savedAll,
  handleSaveAll,
  pendingCount,
  savingAll,
  roundKey = '',
  onHeightChange,
}: SaveAllProps) {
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
    if (!showSaveBar) {
      onHeightChangeRef.current?.(0)
      return
    }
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
  }, [showSaveBar])

  if (!showSaveBar) return null

  const statusSnapshot = hasStatus
    ? { replicating, replicateFeedback, canRetryReplicate }
    : lastStatusRef.current
  const statusResizeKey = `${statusSnapshot.replicating ? '1' : '0'}:${statusSnapshot.replicateFeedback.map((f) => f.id).join(',')}:${statusSnapshot.canRetryReplicate ? '1' : '0'}`
  const displayedBulkError = bulkError ?? lastBulkErrorRef.current

  return (
    <div ref={barRef} className={styles.saveAllBar} data-save-all-bar>
      <div className={styles.saveAllStatus} aria-live="polite">
        <Collapse
          key={`status-${roundKey}`}
          open={hasStatus}
          resizeKey={statusResizeKey}
          className={styles.saveAllStatusCollapse}
        >
          <div className={styles.saveAllStatusInner}>
            {statusSnapshot.replicating && (
              <span className={styles.replicateInfo}>Aplicando nos outros grupos...</span>
            )}
            {statusSnapshot.replicateFeedback.map((f) => (
              <span key={f.id} className={f.ok ? styles.importSuccess : styles.importError}>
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
      <Collapse
        key={`error-${roundKey}`}
        open={Boolean(bulkError)}
        className={styles.saveAllErrorCollapse}
      >
        {displayedBulkError && <span className={styles.error}>{displayedBulkError}</span>}
      </Collapse>
      <Button
        size="sm"
        className={`${styles.saveAllBtn} ${savedAll ? styles.saveAllBtnSaved : ''}`}
        onClick={handleSaveAll}
        disabled={pendingCount === 0 || savingAll}
      >
        <StableLabel reserve={['Salvar todos (00)', 'Tudo salvo!']}>
          {saveAllLabel(savingAll, savedAll, pendingCount)}
        </StableLabel>
      </Button>
    </div>
  )
}
