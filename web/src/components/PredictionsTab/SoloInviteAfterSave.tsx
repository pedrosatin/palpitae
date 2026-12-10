import { trackShareInvite } from '../../analytics/funnel'
import { WhatsAppShareButton } from '../ShareButtons'
import { buildInviteLink, buildInviteMessage } from '../../lib/invite'
import styles from './PredictionsTab.module.css'

interface SoloInviteAfterSaveProps {
  groupName?: string
  inviteCode: string
}

export default function SoloInviteAfterSave({ groupName, inviteCode }: SoloInviteAfterSaveProps) {
  const inviteLink = buildInviteLink(inviteCode)

  return (
    <div className={styles.soloInviteAfterSave} role="status">
      <p className={styles.soloInviteAfterSaveText}>Palpite salvo! Chama a galera no WhatsApp</p>
      <WhatsAppShareButton
        label="WhatsApp"
        eventContext="first_prediction_solo"
        shareLink={inviteLink}
        message={buildInviteMessage(groupName)}
        onShared={(method) => trackShareInvite(method, 'first_prediction_solo')}
      />
    </div>
  )
}
