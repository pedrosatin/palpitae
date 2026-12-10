import { useMutation } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { trackEvent } from '../../analytics/ga'
import Button from '../../components/Button'
import { registerPasskey } from '../../lib/passkeys'
import { dismissPasskeyOffer } from '../../lib/passkeyPrompt'
import styles from './PasskeyOfferCard.module.css'

interface PasskeyOfferCardProps {
  onDone: () => void
}

export default function PasskeyOfferCard({ onDone }: PasskeyOfferCardProps) {
  const navigate = useNavigate()
  const createMutation = useMutation({
    mutationFn: registerPasskey,
    onSuccess: (result) => {
      if (result === 'ok') {
        trackEvent('passkey_created')
        dismissPasskeyOffer()
        onDone()
        return
      }
      dismissPasskeyOffer()
      onDone()
      void navigate('/configuracoes')
    },
    onError: () => {
      dismissPasskeyOffer()
      onDone()
      void navigate('/configuracoes')
    },
  })

  function dismiss() {
    trackEvent('click_dashboard_dispensar_passkey')
    dismissPasskeyOffer()
    onDone()
  }

  return (
    <section className={styles.card} aria-label="Entrar mais rápido neste aparelho">
      <div className={styles.text}>
        <h2 className={styles.title}>Entre mais rápido neste aparelho</h2>
        <p className={styles.hint}>
          Crie uma passkey para entrar com a digital, o rosto ou o PIN, sem abrir o Google.
        </p>
      </div>
      <div className={styles.actions}>
        <Button
          variant="primary"
          size="sm"
          type="button"
          onClick={() => {
            trackEvent('click_dashboard_criar_passkey')
            createMutation.mutate()
          }}
          disabled={createMutation.isPending}
        >
          {createMutation.isPending ? 'Criando…' : 'Criar passkey'}
        </Button>
        <Button
          variant="ghost"
          size="sm"
          type="button"
          onClick={dismiss}
          disabled={createMutation.isPending}
        >
          Agora não
        </Button>
      </div>
    </section>
  )
}
