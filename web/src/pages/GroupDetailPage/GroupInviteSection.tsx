import { useEffect, useState } from 'react'
import { trackShareInvite } from '../../analytics/funnel'
import { trackEvent } from '../../analytics/ga'
import Button from '../../components/Button'
import ShareButtons from '../../components/ShareButtons'
import { buildInviteLink, buildInviteMessage } from '../../lib/invite'
import styles from './GroupDetailPage.module.css'
import shared from '../../components/modal-shared.module.css'
import StableLabel from '../../components/StableLabel'

interface GroupInviteSectionProps {
  inviteCode: string
  groupName?: string
  memberCount: number
  onRotate?: () => void
  rotating?: boolean
}

function GroupInviteSection({
  inviteCode,
  groupName,
  memberCount,
  onRotate,
  rotating,
}: GroupInviteSectionProps) {
  const [copied, setCopied] = useState<'code' | 'link' | null>(null)
  const ownerIsAlone = memberCount === 1
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(null), 2000)
    return () => clearTimeout(timer)
  }, [copied])

  function getShareLink() {
    return buildInviteLink(inviteCode)
  }

  async function copyCode() {
    await navigator.clipboard.writeText(inviteCode)
    trackEvent('click_group_detail_copiar_codigo')
    trackShareInvite('copy_code', 'group_detail')
    setCopied('code')
  }

  async function copyLink() {
    await navigator.clipboard.writeText(getShareLink())
    trackEvent('click_group_detail_copiar_link')
    trackShareInvite('copy_link', 'group_detail')
    setCopied('link')
  }

  return (
    <section>
      {ownerIsAlone && (
        <p className={styles.inviteAloneNote}>Seu bolão ainda só tem você. Chama a galera!</p>
      )}
      <div className={styles.inviteRow}>
        <div className={styles.codeBox}>
          <span className={styles.codeLabel}>Código</span>
          <div className={styles.codeValueRow}>
            <span className={styles.code}>{inviteCode}</span>
            <Button variant="outline" size="sm" onClick={copyCode}>
              <StableLabel reserve="Copiado!">
                {copied === 'code' ? 'Copiado!' : 'Copiar'}
              </StableLabel>
            </Button>
          </div>
        </div>
        <div className={styles.linkBox}>
          <span className={styles.codeLabel}>Link direto</span>
          <div className={styles.linkValueRow}>
            <span className={shared.linkText}>{getShareLink()}</span>
            <Button variant="outline" size="sm" onClick={copyLink}>
              <StableLabel reserve={['Copiado!', 'Copiar link']}>
                {copied === 'link' ? 'Copiado!' : 'Copiar link'}
              </StableLabel>
            </Button>
          </div>
        </div>
      </div>
      <ShareButtons
        shareLink={getShareLink()}
        eventContext="group_detail"
        message={buildInviteMessage(groupName)}
      />
      {onRotate && (
        <div className={styles.inviteRotateRow}>
          <span className={styles.inviteRotateHint}>
            Se o código vazou, gere outro. O atual deixa de funcionar.
          </span>
          <Button variant="ghost" size="sm" onClick={onRotate} disabled={rotating}>
            {rotating ? 'Trocando...' : 'Trocar código'}
          </Button>
        </div>
      )}
    </section>
  )
}

export default GroupInviteSection
