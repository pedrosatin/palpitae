import { useState } from 'react'
import { trackShareInvite } from '../../analytics/funnel'
import { trackEvent } from '../../analytics/ga'
import type { ExactMilestone } from '../../lib/exactMilestones'
import {
  buildMilestoneShareCardData,
  milestoneShareFileName,
  milestoneShareText,
  renderMilestoneShareCardBlob,
} from '../../lib/milestoneShareCard'
import type { DoubledExact, RoundStanding, RoundTally } from '../../lib/roundSummary'
import {
  buildRoundShareCardData,
  renderRoundShareCardBlob,
  roundShareFileName,
  roundShareText,
} from '../../lib/roundShareCard'
import {
  buildUnlikelyExactShareCardData,
  renderUnlikelyExactShareCardBlob,
  unlikelyExactShareFileName,
  unlikelyExactShareText,
} from '../../lib/unlikelyExactShareCard'
import { shareOrDownloadImage } from '../../lib/shareImage'
import Button from '../Button'
import StableLabel from '../StableLabel'
import styles from './RoundSummary.module.css'

interface RoundShareActionsProps {
  groupName?: string
  crossed: ExactMilestone[]
  exactHits: number
  unlikelyExact: boolean
  shareLink: string | null
}

type DownloadNotice =
  | { kind: 'copied' }
  | { kind: 'downloaded' }
  | { kind: 'manual'; link: string }
  | null

interface RoundShareInput {
  groupName?: string
  streak?: number
  roundLabel: string
  postponed: number
  own: RoundTally
  standings: RoundStanding[]
  self: RoundStanding
  doubled: DoubledExact | null
  pointsExact: number
}

async function shareRoundImage(input: RoundShareInput): Promise<boolean> {
  trackEvent('click_resumo_rodada_compartilhar', { doubled_exact: input.doubled ? 1 : 0 })
  try {
    const data = buildRoundShareCardData({
      groupName: input.groupName ?? 'Palpitae',
      roundLabel: input.roundLabel,
      streak: input.streak,
      standings: input.standings,
      self: { ...input.own, position: input.self.position },
      postponed: input.postponed,
      doubled: input.doubled,
      pointsExact: input.pointsExact,
      origin: window.location.origin,
    })
    const blob = await renderRoundShareCardBlob(data)
    if (!blob) return false
    await shareOrDownloadImage(
      blob,
      roundShareFileName(input.roundLabel),
      roundShareText(data),
    )
    return true
  } catch {
    return false
  }
}

async function copyShareText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}

async function shareMilestoneImage(input: {
  groupName?: string
  crossed: ExactMilestone[]
  exactHits: number
  shareLink: string | null
}): Promise<{ ok: boolean; notice: DownloadNotice }> {
  const card = buildMilestoneShareCardData({
    groupName: input.groupName ?? 'Palpitae',
    crossed: input.crossed,
    exactHits: input.exactHits,
    origin: window.location.origin,
    groupLink: input.shareLink,
  })
  if (!card) return { ok: true, notice: null }
  trackEvent('click_resumo_marco_compartilhar')
  try {
    const blob = await renderMilestoneShareCardBlob(card)
    if (!blob) return { ok: false, notice: null }
    const text = milestoneShareText(card, input.shareLink)
    const result = await shareOrDownloadImage(blob, milestoneShareFileName(card.milestone), text)
    if (result === 'shared') {
      trackShareInvite('native', 'exact_milestone')
      return { ok: true, notice: null }
    }
    if (result === 'cancelled') return { ok: true, notice: null }

    if (input.shareLink) {
      const copied = await copyShareText(text)
      if (copied) {
        trackShareInvite('copy_link', 'exact_milestone')
        return { ok: true, notice: { kind: 'copied' } }
      }
      return { ok: true, notice: { kind: 'manual', link: input.shareLink } }
    }
    return { ok: true, notice: { kind: 'downloaded' } }
  } catch {
    return { ok: false, notice: null }
  }
}

async function shareUnlikelyExactImage(input: {
  groupName?: string
  unlikelyExact: boolean
  shareLink: string | null
}): Promise<{ ok: boolean; notice: DownloadNotice }> {
  const card = buildUnlikelyExactShareCardData({
    groupName: input.groupName ?? 'Palpitae',
    hasUnlikelyExact: input.unlikelyExact,
    origin: window.location.origin,
    groupLink: input.shareLink,
  })
  if (!card) return { ok: true, notice: null }
  trackEvent('click_resumo_improvavel_compartilhar')
  try {
    const blob = await renderUnlikelyExactShareCardBlob(card)
    if (!blob) return { ok: false, notice: null }
    const text = unlikelyExactShareText(card, input.shareLink)
    const result = await shareOrDownloadImage(
      blob,
      unlikelyExactShareFileName(),
      text,
    )
    if (result === 'shared') {
      trackShareInvite('native', 'unlikely_exact')
      return { ok: true, notice: null }
    }
    if (result === 'cancelled') return { ok: true, notice: null }

    if (input.shareLink) {
      const copied = await copyShareText(text)
      if (copied) {
        trackShareInvite('copy_link', 'unlikely_exact')
        return { ok: true, notice: { kind: 'copied' } }
      }
      return { ok: true, notice: { kind: 'manual', link: input.shareLink } }
    }
    return { ok: true, notice: { kind: 'downloaded' } }
  } catch {
    return { ok: false, notice: null }
  }
}

export function useRoundShare(roundKey: string) {
  const [sharing, setSharing] = useState(false)
  const [failedRound, setFailedRound] = useState<string | null>(null)

  async function share(input: RoundShareInput) {
    setSharing(true)
    setFailedRound(null)
    const ok = await shareRoundImage(input)
    if (!ok) setFailedRound(roundKey)
    setSharing(false)
  }

  return { sharing, failed: failedRound === roundKey, share }
}

const ROUND_SHARE_LABEL = 'Compartilhar'
const ROUND_SHARING_LABEL = 'Gerando...'

export function RoundShareButton({
  sharing,
  onShare,
}: {
  sharing: boolean
  onShare: () => void
}) {
  return (
    <Button
      variant="outline"
      size="sm"
      aria-label="Compartilhar rodada"
      onClick={onShare}
      disabled={sharing}
    >
      <StableLabel reserve={[ROUND_SHARE_LABEL, ROUND_SHARING_LABEL]}>
        {sharing ? ROUND_SHARING_LABEL : ROUND_SHARE_LABEL}
      </StableLabel>
    </Button>
  )
}

export function RoundShareActions({
  groupName,
  crossed,
  exactHits,
  unlikelyExact,
  shareLink,
}: RoundShareActionsProps) {
  const [sharingMilestone, setSharingMilestone] = useState(false)
  const [sharingUnlikely, setSharingUnlikely] = useState(false)
  const [shareError, setShareError] = useState(false)
  const [downloadNotice, setDownloadNotice] = useState<DownloadNotice>(null)

  const canShareUnlikely = unlikelyExact
  if (crossed.length === 0 && !canShareUnlikely) return null

  async function onShareMilestone() {
    setSharingMilestone(true)
    setShareError(false)
    setDownloadNotice(null)
    const { ok, notice } = await shareMilestoneImage({
      groupName,
      crossed,
      exactHits,
      shareLink,
    })
    if (!ok) setShareError(true)
    else setDownloadNotice(notice)
    setSharingMilestone(false)
  }

  async function onShareUnlikely() {
    setSharingUnlikely(true)
    setShareError(false)
    setDownloadNotice(null)
    const { ok, notice } = await shareUnlikelyExactImage({
      groupName,
      unlikelyExact,
      shareLink,
    })
    if (!ok) setShareError(true)
    else setDownloadNotice(notice)
    setSharingUnlikely(false)
  }

  return (
    <div className={styles.actions}>
      {crossed.length > 0 && (
        <Button
          variant="primary"
          size="sm"
          onClick={onShareMilestone}
          disabled={sharingMilestone}
        >
          <StableLabel reserve={['Compartilhar marco', 'Gerando imagem...']}>
            {sharingMilestone ? 'Gerando imagem...' : 'Compartilhar marco'}
          </StableLabel>
        </Button>
      )}
      {canShareUnlikely && (
        <Button
          variant={crossed.length > 0 ? 'secondary' : 'primary'}
          size="sm"
          onClick={onShareUnlikely}
          disabled={sharingUnlikely}
        >
          <StableLabel reserve={['Compartilhar placar improvável', 'Gerando imagem...']}>
            {sharingUnlikely ? 'Gerando imagem...' : 'Compartilhar placar improvável'}
          </StableLabel>
        </Button>
      )}
      {shareError && (
        <span className={styles.error} role="alert">
          Não foi possível gerar a imagem neste navegador.
        </span>
      )}
      {downloadNotice?.kind === 'copied' && (
        <span className={styles.noticeOk} role="status">
          Imagem baixada e link copiado
        </span>
      )}
      {downloadNotice?.kind === 'downloaded' && (
        <span className={styles.noticeOk} role="status">
          Imagem baixada
        </span>
      )}
      {downloadNotice?.kind === 'manual' && (
        <span className={styles.noticeManual} role="status">
          Imagem baixada. Copie o link:{' '}
          <a href={downloadNotice.link} className={styles.noticeLink}>
            {downloadNotice.link}
          </a>
        </span>
      )}
    </div>
  )
}
