import { useState } from 'react'
import { trackShareInvite } from '../../analytics/funnel'
import { trackEvent } from '../../analytics/ga'
import { buildInviteLink, buildInviteMessage } from '../../lib/invite'
import {
  buildRoundPicksShareCardData,
  renderRoundPicksShareCardBlob,
  roundPicksShareFileName,
  roundPicksShareText,
} from '../../lib/roundPicksShareCard'
import { shareOrDownloadImage } from '../../lib/shareImage'
import Button from '../Button'
import type { Match, Prediction } from '../MatchCard/types'
import { WhatsAppShareButton } from '../ShareButtons'
import StableLabel from '../StableLabel'
import styles from './PredictionsTab.module.css'

interface SavedPicksShareProps {
  groupName?: string
  roundKey: string
  roundLabel: string
  matches: Match[]
  predictions: ReadonlyMap<string, Prediction>
  shareLink: string | null
  soloInviteCode?: string | null
}

type ShareMethod = 'native' | 'copy_link' | 'download'

type Outcome =
  | { kind: 'idle' }
  | { kind: 'error' }
  | { kind: 'copied' }
  | { kind: 'downloaded' }
  | { kind: 'manual'; link: string }

const SHARE_LABEL = 'Compartilhar palpite'
const SHARING_LABEL = 'Gerando imagem...'

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}

function trackShared(method: ShareMethod, solo: boolean): void {
  trackEvent('share_round_picks', { method, context: 'predictions_save' })
  if (solo && method !== 'download') trackShareInvite(method, 'predictions_save_solo')
}

export default function SavedPicksShare({
  groupName,
  roundKey,
  roundLabel,
  matches,
  predictions,
  shareLink,
  soloInviteCode,
}: SavedPicksShareProps) {
  const [sharing, setSharing] = useState(false)
  const [outcome, setOutcome] = useState<Outcome>({ kind: 'idle' })
  const solo = Boolean(soloInviteCode)
  const groupLink = soloInviteCode ? buildInviteLink(soloInviteCode) : shareLink

  async function share() {
    trackEvent('click_predictions_compartilhar_palpite', { round: roundKey })
    const data = buildRoundPicksShareCardData({
      groupName: groupName ?? 'Palpitae',
      roundLabel,
      matches,
      predictions,
      origin: window.location.origin,
      groupLink,
    })
    if (!data) return { kind: 'error' } as const
    const blob = await renderRoundPicksShareCardBlob(data)
    if (!blob) return { kind: 'error' } as const
    const text = roundPicksShareText(data)
    const result = await shareOrDownloadImage(blob, roundPicksShareFileName(roundLabel), text)
    if (result === 'cancelled') return { kind: 'idle' } as const
    if (result === 'shared') {
      trackShared('native', solo)
      return { kind: 'idle' } as const
    }
    if (groupLink) {
      if (await copyText(text)) {
        trackShared('copy_link', solo)
        return { kind: 'copied' } as const
      }
      trackShared('download', solo)
      return { kind: 'manual', link: groupLink } as const
    }
    trackShared('download', solo)
    return { kind: 'downloaded' } as const
  }

  async function onShare() {
    setSharing(true)
    setOutcome({ kind: 'idle' })
    try {
      setOutcome(await share())
    } catch {
      setOutcome({ kind: 'error' })
    }
    setSharing(false)
  }

  return (
    <section className={styles.afterSave} aria-label="Palpite salvo">
      <p className={styles.afterSaveText} role="status">
        {solo
          ? 'Palpite salvo! Manda o card e chama a galera'
          : 'Palpite salvo! Manda pro grupo e começa a resenha'}
      </p>
      <div className={styles.afterSaveActions}>
        <Button variant="primary" size="sm" onClick={onShare} disabled={sharing}>
          <StableLabel reserve={[SHARE_LABEL, SHARING_LABEL]}>
            {sharing ? SHARING_LABEL : SHARE_LABEL}
          </StableLabel>
        </Button>
        {soloInviteCode && (
          <WhatsAppShareButton
            label="WhatsApp"
            eventContext="first_prediction_solo"
            shareLink={buildInviteLink(soloInviteCode)}
            message={buildInviteMessage(groupName)}
            onShared={(method) => trackShareInvite(method, 'first_prediction_solo')}
          />
        )}
      </div>
      {outcome.kind === 'error' && (
        <p className={styles.afterSaveError} role="alert">
          Não foi possível gerar a imagem neste navegador.
        </p>
      )}
      {outcome.kind === 'copied' && (
        <p className={styles.afterSaveNotice} role="status">
          Imagem baixada e link copiado
        </p>
      )}
      {outcome.kind === 'downloaded' && (
        <p className={styles.afterSaveNotice} role="status">
          Imagem baixada
        </p>
      )}
      {outcome.kind === 'manual' && (
        <p className={styles.afterSaveNotice} role="status">
          Imagem baixada. Copie o link:{' '}
          <a href={outcome.link} className={styles.afterSaveLink}>
            {outcome.link}
          </a>
        </p>
      )}
    </section>
  )
}
