import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { trackEvent } from '../../analytics/ga'
import Button from '../../components/Button'
import { continueGroupSeason, type NextSeasonInfo } from '../../lib/seasonInvites'
import styles from './GroupDetailPage.module.css'

interface ContinueSeasonBannerProps {
  groupId: string
  nextSeason: NextSeasonInfo
  onContinued?: (successorGroupId: string) => void
}

export default function ContinueSeasonBanner({
  groupId,
  nextSeason,
  onContinued,
}: ContinueSeasonBannerProps) {
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const hasSuccessor = Boolean(nextSeason.successor_group_id)

  async function handleContinue() {
    if (hasSuccessor && nextSeason.successor_group_id) {
      trackEvent('click_group_open_next_season')
      void navigate(`/grupos/${nextSeason.successor_group_id}`)
      return
    }

    setBusy(true)
    setError(null)
    trackEvent('click_group_continue_season')
    try {
      const result = await continueGroupSeason(groupId)
      onContinued?.(result.group.id)
      void navigate(`/grupos/${result.group.id}`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível continuar o grupo')
      setBusy(false)
    }
  }

  return (
    <section className={styles.continueSeasonBanner} aria-label="Próxima temporada">
      <div className={styles.continueSeasonCopy}>
        <h2 className={styles.continueSeasonTitle}>
          {hasSuccessor
            ? `Grupo de ${nextSeason.season} já criado`
            : `Continuar no ${nextSeason.competition_name} ${nextSeason.season}`}
        </h2>
        <p className={styles.continueSeasonText}>
          {hasSuccessor
            ? 'Abra o grupo novo para convidar de novo quem ainda não aceitou.'
            : 'Cria um grupo novo com o mesmo nome e as mesmas regras. Cada membro antigo recebe um convite e só entra se aceitar.'}
        </p>
      </div>
      <Button
        variant="primary"
        size="sm"
        onClick={() => void handleContinue()}
        disabled={busy}
        aria-busy={busy || undefined}
      >
        {busy
          ? 'Continuando...'
          : hasSuccessor
            ? `Abrir grupo ${nextSeason.season}`
            : 'Continuar na próxima temporada'}
      </Button>
      {error && (
        <p className={styles.continueSeasonError} role="alert">
          {error}
        </p>
      )}
    </section>
  )
}
