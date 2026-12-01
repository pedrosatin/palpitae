import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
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
}

function ModalFallback({ failed, onRetry, onClose }: ModalFallbackProps) {
  const messageId = useId()
  return createPortal(
    <>
      <div
        role="presentation"
        className={`${styles.backdrop} ${styles.pending}`}
        aria-busy={!failed}
        onClick={onClose}
      />
      {failed && (
        <div className={styles.viewport}>
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby={messageId}
            className={styles.modal}
            onKeyDown={(event) => {
              if (event.key === 'Escape') onClose()
            }}
          >
            <div className={styles.body}>
              <p id={messageId} className={styles.loadError}>
                Não foi possível abrir agora.
              </p>
              <div className={styles.loadErrorActions}>
                <Button variant="secondary" onClick={onClose}>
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

  if (loading || failed) return <ModalFallback failed={failed} onRetry={retry} onClose={onClose} />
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
