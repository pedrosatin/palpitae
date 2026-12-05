import type { ReactNode } from 'react'
import Modal from '../../components/Modal'
import GroupInviteSection from './GroupInviteSection'
import GroupLinkSection from './GroupLinkSection'
import styles from './GroupDetailPage.module.css'

interface GroupInviteDialogProps {
  isOpen: boolean
  onClose: () => void
  groupName: string
  memberCount: number
  inviteCode?: string | null
  publicId?: string | null
  rotating: boolean
  onRotate: () => void
  confirmation: ReactNode
}

export default function GroupInviteDialog({
  isOpen,
  onClose,
  groupName,
  memberCount,
  inviteCode,
  publicId,
  rotating,
  onRotate,
  confirmation,
}: GroupInviteDialogProps) {
  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Convidar membros"
      analyticsId="convidar_membros"
    >
      <div className={styles.inviteSections}>
        {inviteCode && (
          <GroupInviteSection
            inviteCode={inviteCode}
            groupName={groupName}
            memberCount={memberCount}
            rotating={rotating}
            onRotate={onRotate}
          />
        )}
        {publicId && <GroupLinkSection publicId={publicId} groupName={groupName} />}
      </div>
      {confirmation}
    </Modal>
  )
}
