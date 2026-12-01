import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import type { ReactNode, RefObject } from 'react'
import { createPortal } from 'react-dom'
import { trackEvent } from '../../analytics/ga'
import { useBaseUiOverlays, type BaseUiOverlays } from '../../lib/loadBaseUiOverlays'
import styles from './Modal.module.css'
import Button from '../Button'

const useIsomorphicLayoutEffect = typeof document !== 'undefined' ? useLayoutEffect : useEffect

export type ModalAnalyticsId =
  | 'palpites_membro'
  | 'confirmacao'
  | 'criar_grupo'
  | 'entrar_grupo'
  | 'regras_grupo'
  | 'compartilhar_resultado'
  | 'configurar_grupo'
  | 'lembretes_palpite'
  | 'jogos_grupo'

interface ModalProps {
  isOpen: boolean
  onClose: () => void
  onOpenChangeComplete?: (open: boolean) => void
  title: string
  analyticsId: ModalAnalyticsId
  children: ReactNode
}

interface ModalDialogProps {
  Dialog: BaseUiOverlays['Dialog']
  backdropShown: boolean
  isOpen: boolean
  onClose: () => void
  onOpenChangeComplete?: (open: boolean) => void
  title: string
  analyticsId: ModalAnalyticsId
  openerRef: RefObject<HTMLElement | null>
  children: ReactNode
}

interface ModalFallbackProps {
  failed: boolean
  onRetry: () => void
  onClose: () => void
  openerRef: RefObject<HTMLElement | null>
}

function ModalFallback({ failed, onRetry, onClose, openerRef }: ModalFallbackProps) {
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

function ModalDialog({
  Dialog,
  backdropShown,
  isOpen,
  onClose,
  onOpenChangeComplete,
  title,
  analyticsId,
  openerRef,
  children,
}: ModalDialogProps) {
  const popupRef = useRef<HTMLDivElement>(null)
  const [entered, setEntered] = useState(false)

  useIsomorphicLayoutEffect(() => {
    setEntered(true)
  }, [])

  function initialFocus() {
    const popup = popupRef.current
    const active = document.activeElement
    return popup && active instanceof HTMLElement && popup.contains(active) ? active : popup
  }

  function finalFocus() {
    const opener = openerRef.current
    return opener?.isConnected ? opener : true
  }

  return (
    <Dialog.Root
      open={isOpen && entered}
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
      onOpenChangeComplete={onOpenChangeComplete}
    >
      <Dialog.Portal>
        <Dialog.Backdrop
          className={backdropShown ? `${styles.backdrop} ${styles.backdropShown}` : styles.backdrop}
        />
        <Dialog.Viewport className={styles.viewport}>
          <Dialog.Popup
            ref={popupRef}
            className={styles.modal}
            initialFocus={initialFocus}
            finalFocus={finalFocus}
          >
            <div className={styles.header}>
              <Dialog.Title className={styles.title}>{title}</Dialog.Title>
              <Button
                variant="ghost"
                size="icon"
                className={styles.closeBtn}
                onClick={() => {
                  trackEvent('click_modal_fechar', { modal: analyticsId })
                  onClose()
                }}
                aria-label="Fechar"
              >
                X
              </Button>
            </div>
            <div className={styles.body}>{children}</div>
          </Dialog.Popup>
        </Dialog.Viewport>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

export default function Modal({
  isOpen,
  onClose,
  onOpenChangeComplete,
  title,
  analyticsId,
  children,
}: ModalProps) {
  const { overlays, loading, failed, retry } = useBaseUiOverlays(isOpen)
  const [waited, setWaited] = useState(false)
  if (loading && !waited) setWaited(true)
  if (!isOpen && waited) setWaited(false)

  const shown = useRef({ title, children })
  if (isOpen) shown.current = { title, children }

  const openerRef = useRef<HTMLElement | null>(null)
  const wasOpenRef = useRef(false)
  if (isOpen && !wasOpenRef.current) {
    openerRef.current = document.activeElement as HTMLElement | null
  }
  wasOpenRef.current = isOpen

  if (loading || failed) {
    return (
      <ModalFallback failed={failed} onRetry={retry} onClose={onClose} openerRef={openerRef} />
    )
  }
  if (!overlays) return null

  return (
    <ModalDialog
      Dialog={overlays.Dialog}
      backdropShown={waited}
      isOpen={isOpen}
      onClose={onClose}
      onOpenChangeComplete={onOpenChangeComplete}
      title={shown.current.title}
      analyticsId={analyticsId}
      openerRef={openerRef}
    >
      {shown.current.children}
    </ModalDialog>
  )
}
