import { useEffect, useRef, useState } from 'react'
import { trackShareInvite } from '../../analytics/funnel'
import { trackEvent } from '../../analytics/ga'
import Button from '../../components/Button'
import StableLabel from '../../components/StableLabel'
import { WhatsAppShareButton } from '../../components/ShareButtons'
import { buildInviteLink, buildInviteMessage } from '../../lib/invite'
import styles from './GroupDetailPage.module.css'

interface GroupSoloInviteBannerProps {
  groupName: string
  inviteCode: string
}

export default function GroupSoloInviteBanner({
  groupName,
  inviteCode,
}: GroupSoloInviteBannerProps) {
  const [copied, setCopied] = useState(false)
  const resetTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const inviteLink = buildInviteLink(inviteCode)

  useEffect(() => () => clearTimeout(resetTimer.current), [])

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(inviteLink)
    } catch {
      return
    }
    trackEvent('click_group_solo_banner_copiar_link')
    trackShareInvite('copy_link', 'group_solo_banner')
    setCopied(true)
    clearTimeout(resetTimer.current)
    resetTimer.current = setTimeout(() => setCopied(false), 2000)
  }

  return (
    <section className={styles.soloInviteBanner} aria-label="Convite do bolão">
      <p className={styles.soloInviteText}>
        Seu bolão ainda só tem você — mande o link no grupo do WhatsApp
      </p>
      <div className={styles.soloInviteActions}>
        <WhatsAppShareButton
          label="WhatsApp"
          eventContext="group_solo_banner"
          shareLink={inviteLink}
          message={buildInviteMessage(groupName)}
          onShared={(method) => trackShareInvite(method, 'group_solo_banner')}
        />
        <Button variant="secondary" size="sm" onClick={() => void copyLink()}>
          <StableLabel reserve={['Copiado!', 'Copiar link']}>
            {copied ? 'Copiado!' : 'Copiar link'}
          </StableLabel>
        </Button>
      </div>
    </section>
  )
}
