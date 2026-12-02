import { useCallback, useEffect, useId, useLayoutEffect, useRef } from 'react'
import type { RefObject } from 'react'
import { createPortal } from 'react-dom'
import styles from './Modal.module.css'
import Button from '../Button'

const useIsomorphicLayoutEffect = typeof document !== 'undefined' ? useLayoutEffect : useEffect

interface ModalFallbackProps {
  failed: boolean
  onRetry: () => void
  onClose: () => void
  openerRef: RefObject<HTMLElement | null>
}

export default function ModalFallback({ failed, onRetry, onClose, openerRef }: ModalFallbackProps) {
  const messageId = useId()
  const dialogRef = useRef<HTMLDivElement>(null)

  const close = useCallback(() => {
    onClose()
    const opener = openerRef.current
    if (opener?.isConnected) opener.focus()
  }, [onClose, openerRef])

  useIsomorphicLayoutEffect(() => {
    const { body, documentElement } = document
    const previousOverflow = body.style.overflow
    const previousPaddingRight = body.style.paddingRight
    const scrollbarWidth =
      documentElement.clientWidth > 0
        ? Math.max(0, window.innerWidth - documentElement.clientWidth)
        : 0
    if (scrollbarWidth > 0) {
      const currentPaddingRight = parseFloat(getComputedStyle(body).paddingRight) || 0
      body.style.paddingRight = `${currentPaddingRight + scrollbarWidth}px`
    }
    body.style.overflow = 'hidden'
    return () => {
      body.style.overflow = previousOverflow
      body.style.paddingRight = previousPaddingRight
    }
  }, [])

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault()
        close()
        return
      }
      if (!failed || event.key !== 'Tab') return
      const dialog = dialogRef.current
      if (!dialog) return
      const buttons = dialog.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')
      if (buttons.length === 0) return
      const first = buttons[0]
      const last = buttons[buttons.length - 1]
      const active = document.activeElement
      if (event.shiftKey) {
        if (active === first || !dialog.contains(active) || active === dialog) {
          event.preventDefault()
          last.focus()
        }
      } else if (active === last || !dialog.contains(active)) {
        event.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [failed, close])

  return createPortal(
    <>
      <div
        role="presentation"
        className={`${styles.backdrop} ${styles.pending}`}
        aria-busy={!failed}
        onClick={close}
      />
      {failed && (
        <div className={styles.viewport}>
          <div
            ref={dialogRef}
            role="alertdialog"
            aria-modal="true"
            aria-labelledby={messageId}
            className={styles.modal}
          >
            <div className={styles.body}>
              <p id={messageId} className={styles.loadError}>
                Não foi possível abrir agora.
              </p>
              <div className={styles.loadErrorActions}>
                <Button variant="secondary" onClick={close}>
                  Fechar
                </Button>
                <Button onClick={onRetry} autoFocus>
                  Tentar de novo
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>,
    document.body,
  )
}
