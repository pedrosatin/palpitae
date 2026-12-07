import { useId, useState } from 'react'
import { trackEvent } from '../../analytics/ga'
import type { TeamStanding } from '../../lib/standings'
import type { DraftMatch } from '../../lib/standingsDraft'
import { standingsDraftShareUrl, type DraftShareContext } from '../../lib/standingsDraftShare'
import { shareOrDownloadImage } from '../../lib/shareImage'
import { renderStandingsShareCard } from '../../lib/standingsShareCard'
import Button from '../Button'
import styles from './StandingsDraft.module.css'

export default function StandingsShare({
  context,
  games,
  current,
  standings,
  round,
  roundLabel,
}: {
  context: DraftShareContext
  games: DraftMatch[]
  current: Map<string, TeamStanding[]>
  standings: Map<string, TeamStanding[]>
  round: string
  roundLabel: string
}) {
  const actionsId = useId()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [manual, setManual] = useState(false)

  const shareUrl = () => standingsDraftShareUrl(window.location.origin, context, round, games)

  async function copyLink() {
    setManual(false)
    trackEvent('click_standings_compartilhar', { type: 'link' })
    try {
      await navigator.clipboard.writeText(shareUrl())
      setMessage('Link copiado.')
    } catch {
      setManual(true)
      setMessage('Copie o link da simulação no campo abaixo.')
    }
  }

  async function shareImage() {
    setManual(false)
    setBusy(true)
    setMessage('')
    trackEvent('click_standings_compartilhar', { type: 'imagem' })
    try {
      const simulated = games.filter(
        ({ match, score }) => match.status !== 'finished' && score !== null,
      ).length
      const blob = await renderStandingsShareCard({
        ...context,
        current,
        standings,
        roundLabel,
        simulated,
      })
      if (!blob) throw new Error('Canvas indisponível')
      const result = await shareOrDownloadImage(
        blob,
        'palpitae-simulacao.png',
        'Simulação · Palpitaê',
      )
      if (result === 'downloaded') setMessage('Imagem baixada.')
    } catch {
      setMessage('Não deu para gerar a imagem da simulação.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className={styles.share}>
      <Button
        variant="secondary"
        size="sm"
        aria-expanded={open}
        aria-controls={actionsId}
        onClick={() => setOpen(!open)}
      >
        Compartilhar
      </Button>
      <div id={actionsId} hidden={!open}>
        <div className={styles.shareActions}>
          <Button variant="secondary" size="sm" onClick={() => void copyLink()}>
            Copiar link
          </Button>
          <Button variant="secondary" size="sm" disabled={busy} onClick={() => void shareImage()}>
            {busy ? 'Gerando imagem...' : 'Compartilhar PNG'}
          </Button>
        </div>
        <p className={styles.shareMessage} role={open ? 'status' : undefined}>
          {message}
        </p>
        {manual && (
          <input
            aria-label="Link da simulação"
            readOnly
            value={shareUrl()}
            onFocus={(event) => event.target.select()}
          />
        )}
      </div>
    </div>
  )
}
