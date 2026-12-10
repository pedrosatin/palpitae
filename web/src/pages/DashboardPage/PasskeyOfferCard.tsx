import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'
import { trackEvent } from '../../analytics/ga'
import Button from '../../components/Button'
import { registerPasskey } from '../../lib/passkeys'
import { dismissPasskeyOffer } from '../../lib/passkeyPrompt'
import styles from './PasskeyOfferCard.module.css'

interface PasskeyOfferCardProps {
  onDone: () => void
}

function errorMessage(result: 'limit' | 'reauth' | 'duplicate' | 'invalid'): string {
  if (result === 'limit') {
    return 'Você já tem o máximo de 10 passkeys. Remova uma em Configurações para criar outra.'
  }
  if (result === 'reauth') {
    return 'Para criar uma passkey, saia e entre de novo com o Google.'
  }
  if (result === 'duplicate') {
    return 'Este aparelho já tem uma passkey desta conta.'
  }
  return 'Não foi possível criar a passkey. Tente de novo.'
}

export default function PasskeyOfferCard({ onDone }: PasskeyOfferCardProps) {
  const [error, setError] = useState<string | null>(null)
  const createMutation = useMutation({
    mutationFn: registerPasskey,
    onMutate: () => setError(null),
    onSuccess: (result) => {
      if (result === 'ok') {
        trackEvent('passkey_created')
        dismissPasskeyOffer()
        onDone()
        return
      }
      if (result === 'cancelled') return
      setError(errorMessage(result))
    },
    onError: () => {
      setError('Não foi possível criar a passkey. Tente de novo.')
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
        {error && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}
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
