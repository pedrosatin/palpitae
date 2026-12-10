import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { trackEvent } from '../../analytics/ga'
import Button from '../../components/Button'
import { useConfirm } from '../../components/ConfirmModal'
import ErrorState from '../../components/ErrorState'
import {
  deletePasskey,
  listPasskeys,
  registerPasskey,
  type PasskeyListItem,
} from '../../lib/passkeys'
import { dismissPasskeyOffer } from '../../lib/passkeyPrompt'
import styles from './SettingsPage.module.css'

const PASSKEYS_QUERY_KEY = ['auth', 'passkeys'] as const

const dateFormat = new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit',
  month: 'short',
  year: 'numeric',
})

function formatPasskeyDate(iso: string): string {
  try {
    return dateFormat.format(new Date(iso))
  } catch {
    return iso
  }
}

function passkeyLabel(item: PasskeyListItem): string {
  if (item.deviceType === 'multiDevice') return 'Passkey sincronizada'
  if (item.deviceType === 'singleDevice') return 'Passkey deste aparelho'
  return 'Passkey'
}

export default function PasskeysSection() {
  const queryClient = useQueryClient()
  const { confirm, confirmDialog } = useConfirm()
  const [actionError, setActionError] = useState<string | null>(null)

  const query = useQuery({
    queryKey: PASSKEYS_QUERY_KEY,
    queryFn: listPasskeys,
  })

  const registerMutation = useMutation({
    mutationFn: registerPasskey,
    onMutate: () => setActionError(null),
    onSuccess: (result) => {
      if (result === 'ok') {
        trackEvent('passkey_created')
        dismissPasskeyOffer()
        void queryClient.invalidateQueries({ queryKey: PASSKEYS_QUERY_KEY })
        return
      }
      if (result === 'limit') {
        setActionError('Você já tem o máximo de 10 passkeys. Remova uma para criar outra.')
        return
      }
      if (result === 'reauth') {
        setActionError('Para criar uma passkey, saia e entre de novo com o Google.')
        return
      }
      setActionError('Não foi possível criar a passkey. Tente de novo.')
    },
    onError: () => {
      setActionError('Não foi possível criar a passkey. Tente de novo.')
    },
  })

  const deleteMutation = useMutation({
    mutationFn: deletePasskey,
    onMutate: () => setActionError(null),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: PASSKEYS_QUERY_KEY })
    },
    onError: (err) => {
      setActionError(
        err instanceof Error && err.message === 'passkey_missing'
          ? 'Essa passkey já foi removida.'
          : 'Não foi possível remover a passkey. Tente de novo.',
      )
    },
  })

  async function handleRemove(item: PasskeyListItem) {
    if (deleteMutation.isPending) return
    trackEvent('click_settings_remover_passkey')
    const ok = await confirm({
      title: 'Remover passkey',
      message: 'Você não poderá mais entrar com esta passkey neste aparelho.',
      confirmLabel: 'Remover',
      danger: true,
    })
    if (!ok) return
    deleteMutation.mutate(item.id)
  }

  const loadError =
    query.isError && !query.data
      ? query.error instanceof Error
        ? query.error.message
        : 'Falha ao carregar passkeys'
      : null
  const error = actionError ?? (loadError ? 'Não foi possível carregar suas passkeys.' : null)
  const passkeys = query.data ?? []

  return (
    <section className={styles.section}>
      <h2 className={styles.sectionTitle}>Passkeys</h2>
      <p className={styles.sectionIntro}>
        Entre neste aparelho sem digitar senha, com a digital, o rosto ou o PIN do sistema.
      </p>

      {error && (
        <ErrorState>
          {error}
          {loadError && (
            <button
              type="button"
              className={styles.retryButton}
              onClick={() => {
                setActionError(null)
                void query.refetch()
              }}
            >
              Tentar novamente
            </button>
          )}
        </ErrorState>
      )}

      {passkeys.length > 0 && (
        <ul className={styles.passkeyList} role="list">
          {passkeys.map((item) => (
            <li key={item.id} className={styles.passkeyRow}>
              <span className={styles.rowText}>
                <span className={styles.rowLabel}>{passkeyLabel(item)}</span>
                <span className={styles.rowHint}>
                  Criada em {formatPasskeyDate(item.createdAt)}
                  {item.lastUsedAt ? ` · Último uso ${formatPasskeyDate(item.lastUsedAt)}` : ''}
                </span>
              </span>
              <Button
                variant="danger"
                size="sm"
                type="button"
                onClick={() => void handleRemove(item)}
                disabled={deleteMutation.isPending}
              >
                Remover
              </Button>
            </li>
          ))}
        </ul>
      )}

      <div className={styles.row}>
        <span className={styles.rowText}>
          <span className={styles.rowLabel}>Nova passkey</span>
          <span className={styles.rowHint}>
            Depois de criar, o Chrome pode oferecer entrada rápida nos botões de login.
          </span>
        </span>
        <Button
          variant="secondary"
          size="sm"
          type="button"
          onClick={() => {
            trackEvent('click_settings_criar_passkey')
            registerMutation.mutate()
          }}
          disabled={registerMutation.isPending}
        >
          {registerMutation.isPending ? 'Criando…' : 'Criar passkey'}
        </Button>
      </div>

      {confirmDialog}
    </section>
  )
}
