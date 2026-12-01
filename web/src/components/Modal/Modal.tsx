import { useRef } from 'react'
import type { ReactNode } from 'react'
import { Dialog } from '@base-ui/react/dialog'
import { trackEvent } from '../../analytics/ga'
import styles from './Modal.module.css'
import Button from '../Button'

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
  title: string
  analyticsId: ModalAnalyticsId
  children: ReactNode
}

export default function Modal({ isOpen, onClose, title, analyticsId, children }: ModalProps) {
  const popupRef = useRef<HTMLDivElement>(null)
  const shown = useRef({ title, children })
  if (isOpen) shown.current = { title, children }

  const openerRef = useRef<HTMLElement | null>(null)
  const wasOpenRef = useRef(false)
  if (isOpen && !wasOpenRef.current) {
    openerRef.current = document.activeElement as HTMLElement | null
  }
  wasOpenRef.current = isOpen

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
      open={isOpen}
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      <Dialog.Portal>
        <Dialog.Backdrop className={styles.backdrop} />
        <Dialog.Viewport className={styles.viewport}>
          <Dialog.Popup
            ref={popupRef}
            className={styles.modal}
            initialFocus={initialFocus}
            finalFocus={finalFocus}
          >
            <div className={styles.header}>
              <Dialog.Title className={styles.title}>{shown.current.title}</Dialog.Title>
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
            <div className={styles.body}>{shown.current.children}</div>
          </Dialog.Popup>
        </Dialog.Viewport>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
