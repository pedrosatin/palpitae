import { useMemo, useState } from 'react'
import { trackEvent } from '../../../analytics/ga'
import {
  buildPeriodShareCardData,
  periodShareFileName,
  periodShareText,
  renderPeriodShareCardBlob,
  sharePeriodOf,
} from '../../../lib/periodShareCard'
import type { PeriodStandingRow, TurnoCut } from '../../../lib/periodStandings'
import { shareOrDownloadImage } from '../../../lib/shareImage'
import Button from '../../Button'
import Collapse from '../../Collapse'
import StableLabel from '../../StableLabel'
import styles from '../LeaderboardTab.module.css'

interface PeriodShareProps {
  groupName?: string
  period: string
  turno: TurnoCut | null
  standings: PeriodStandingRow[]
  members: ReadonlyArray<{ user_id: string; display_name: string }>
  currentUserId: string
  shareLink: string | null
}

type ShareMethod = 'native' | 'copy_link' | 'download'

type Notice =
  | { kind: 'error' }
  | { kind: 'copied' }
  | { kind: 'downloaded' }
  | { kind: 'manual'; link: string }

const SHARE_LABEL = 'Compartilhar ranking'
const SHARING_LABEL = 'Gerando imagem...'

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}

function NoticeText({ notice }: { notice: Notice }) {
  if (notice.kind === 'error') {
    return (
      <p className={styles.shareError} role="alert">
        Não foi possível gerar a imagem neste navegador.
      </p>
    )
  }
  if (notice.kind === 'manual') {
    return (
      <p className={styles.shareNotice} role="status">
        Imagem baixada. Copie o link:{' '}
        <a href={notice.link} className={styles.shareLink}>
          {notice.link}
        </a>
      </p>
    )
  }
  return (
    <p className={styles.shareNotice} role="status">
      {notice.kind === 'copied' ? 'Imagem baixada e link copiado' : 'Imagem baixada'}
    </p>
  )
}

export default function PeriodShare({
  groupName,
  period,
  turno,
  standings,
  members,
  currentUserId,
  shareLink,
}: PeriodShareProps) {
  const [sharing, setSharing] = useState(false)
  const [notice, setNotice] = useState<Notice | null>(null)
  const [noticeOpen, setNoticeOpen] = useState(false)
  const data = useMemo(
    () =>
      buildPeriodShareCardData({
        groupName: groupName ?? 'Palpitae',
        period,
        turno,
        standings,
        members,
        currentUserId,
        origin: typeof window === 'undefined' ? '' : window.location.origin,
        groupLink: shareLink,
      }),
    [groupName, period, turno, standings, members, currentUserId, shareLink],
  )
  if (!data) {
    return (
      <div className={styles.periodShare} aria-hidden="true">
        <Button variant="outline" size="sm" disabled tabIndex={-1}>
          <span className="sr-only">{SHARE_LABEL}</span>
        </Button>
      </div>
    )
  }
  const card = data
  const sharePeriod = sharePeriodOf(period)

  function tracked(method: ShareMethod): void {
    trackEvent('share_period_ranking', { method, period: sharePeriod })
  }

  async function share(): Promise<Notice | null> {
    const blob = await renderPeriodShareCardBlob(card)
    if (!blob) return { kind: 'error' }
    const text = periodShareText(card)
    const result = await shareOrDownloadImage(blob, periodShareFileName(card), text)
    if (result === 'cancelled') return null
    if (result === 'shared') {
      tracked('native')
      return null
    }
    if (card.groupLink && (await copyText(text))) {
      tracked('copy_link')
      return { kind: 'copied' }
    }
    tracked('download')
    return card.groupLink ? { kind: 'manual', link: card.groupLink } : { kind: 'downloaded' }
  }

  async function onShare() {
    trackEvent('click_leaderboard_compartilhar_periodo', { period: sharePeriod })
    setSharing(true)
    setNoticeOpen(false)
    let next: Notice | null
    try {
      next = await share()
    } catch {
      next = { kind: 'error' }
    }
    if (next) {
      setNotice(next)
      setNoticeOpen(true)
    }
    setSharing(false)
  }

  return (
    <div className={styles.periodShare}>
      <Button variant="outline" size="sm" onClick={() => void onShare()} disabled={sharing}>
        <StableLabel reserve={[SHARE_LABEL, SHARING_LABEL]}>
          {sharing ? SHARING_LABEL : SHARE_LABEL}
        </StableLabel>
      </Button>
      <Collapse open={noticeOpen} className={styles.shareCollapse}>
        {notice && <NoticeText notice={notice} />}
      </Collapse>
    </div>
  )
}
