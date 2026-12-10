import { useEffect, useId, useState } from 'react'
import { trackEvent } from '../../analytics/ga'
import type { TeamStanding } from '../../lib/standings'
import type { DraftMatch } from '../../lib/standingsDraft'
import { standingsDraftShareUrl, type DraftShareContext } from '../../lib/standingsDraftShare'
import { shareOrDownloadImage } from '../../lib/shareImage'
import { renderStandingsShareCard } from '../../lib/standingsShareCard'
import Button from '../Button'
import CheckIcon from '../CheckIcon'
import Collapse from '../Collapse'
import StableLabel from '../StableLabel'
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
  const [copied, setCopied] = useState(0)

  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(0), 2000)
    return () => clearTimeout(timer)
  }, [copied])

  const shareUrl = () => standingsDraftShareUrl(window.location.origin, context, round, games)

  async function copyLink() {
    setManual(false)
    setMessage('')
    trackEvent('click_standings_compartilhar', { type: 'link' })
    try {
      await navigator.clipboard.writeText(shareUrl())
      setCopied((count) => count + 1)
    } catch {
      setCopied(0)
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
      <Collapse id={actionsId} open={open}>
        <div className={styles.shareActions}>
          <Button variant="secondary" size="sm" onClick={() => void copyLink()}>
            <StableLabel reserve={['Copiar link', 'Link copiado']}>
              {copied ? (
                <span className={styles.shareCopied}>
                  <CheckIcon key={copied} justSaved />
                  Link copiado
                </span>
              ) : (
                'Copiar link'
              )}
            </StableLabel>
          </Button>
          <Button variant="secondary" size="sm" disabled={busy} onClick={() => void shareImage()}>
            <StableLabel reserve={['Compartilhar PNG', 'Gerando imagem...']}>
              {busy ? 'Gerando imagem...' : 'Compartilhar PNG'}
            </StableLabel>
          </Button>
        </div>
        <p className="sr-only" role="status">
          {copied ? `Link copiado${copied > 1 ? ` (${copied})` : ''}.` : ''}
        </p>
        <p className={styles.shareMessage} role="status">
          {message}
        </p>
        <div className={styles.shareManual}>
          {manual && (
            <input
              aria-label="Link da simulação"
              readOnly
              value={shareUrl()}
              onFocus={(event) => event.target.select()}
            />
          )}
        </div>
      </Collapse>
    </div>
  )
}
