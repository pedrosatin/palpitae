import { useEffect, useRef, useState } from 'react'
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
import SharePanel from './SharePanel'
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

type Preview = { kind: 'idle' } | { kind: 'loading' } | { kind: 'failed' } | { kind: 'ready'; url: string }

const SHARE_LABEL = 'Compartilhar palpite'
const SHARE_SHORT_LABEL = 'Compartilhar'
const SHARING_LABEL = 'Gerando...'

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

  const [preview, setPreview] = useState<Preview>({ kind: 'idle' })
  const previewUrl = useRef<string | null>(null)

  useEffect(
    () => () => {
      if (previewUrl.current) URL.revokeObjectURL(previewUrl.current)
    },
    [],
  )

  function buildCard() {
    return buildRoundPicksShareCardData({
      groupName: groupName ?? 'Palpitae',
      roundLabel,
      matches,
      predictions,
      origin: window.location.origin,
      groupLink,
    })
  }

  async function share() {
    trackEvent('click_predictions_compartilhar_palpite', { round: roundKey })
    const data = buildCard()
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

  function onToggle(expanded: boolean) {
    trackEvent('click_predictions_palpite_salvo_expandir', { expanded: expanded ? 1 : 0 })
    if (expanded && preview.kind === 'idle') void loadPreview()
  }

  async function loadPreview() {
    setPreview({ kind: 'loading' })
    const data = buildCard()
    const blob = data ? await renderRoundPicksShareCardBlob(data).catch(() => null) : null
    if (!blob || typeof URL.createObjectURL !== 'function') {
      setPreview({ kind: 'failed' })
      return
    }
    const url = URL.createObjectURL(blob)
    previewUrl.current = url
    setPreview({ kind: 'ready', url })
  }

  return (
    <SharePanel
      label="Palpite salvo"
      title="Palpite salvo"
      meta={solo ? 'Manda o card e chama a galera' : 'Manda pro grupo e começa a resenha'}
      highlight
      onToggle={onToggle}
      action={
        <>
          <Button
            variant="primary"
            size="sm"
            aria-label={SHARE_LABEL}
            onClick={() => void onShare()}
            disabled={sharing}
          >
            <StableLabel reserve={[SHARE_SHORT_LABEL, SHARING_LABEL]}>
              {sharing ? SHARING_LABEL : SHARE_SHORT_LABEL}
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
        </>
      }
      status={
        <>
          <span className="sr-only" role="status">
            Palpite salvo
          </span>
          <ShareOutcome outcome={outcome} />
        </>
      }
    >
      {preview.kind !== 'failed' && (
        <div className={styles.afterSavePreview}>
          {preview.kind === 'ready' && (
            <img src={preview.url} alt="Prévia do card com os seus palpites" />
          )}
        </div>
      )}
    </SharePanel>
  )
}

function ShareOutcome({ outcome }: { outcome: Outcome }) {
  if (outcome.kind === 'error')
    return (
      <p className={styles.afterSaveError} role="alert">
        Não foi possível gerar a imagem neste navegador.
      </p>
    )
  if (outcome.kind === 'copied')
    return (
      <p className={styles.afterSaveNotice} role="status">
        Imagem baixada e link copiado
      </p>
    )
  if (outcome.kind === 'downloaded')
    return (
      <p className={styles.afterSaveNotice} role="status">
        Imagem baixada
      </p>
    )
  if (outcome.kind === 'manual')
    return (
      <p className={styles.afterSaveNotice} role="status">
        Imagem baixada. Copie o link:{' '}
        <a href={outcome.link} className={styles.afterSaveLink}>
          {outcome.link}
        </a>
      </p>
    )
  return null
}
