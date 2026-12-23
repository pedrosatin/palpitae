import Avatar from '../Avatar'
import styles from './LeaderboardTab.module.css'
import type { Member } from './types'

export default function MemberIdentity({
  member,
  isSelf,
  badge,
  onOpen,
}: {
  member: Member
  isSelf: boolean
  badge: { title: string; label: string } | undefined
  onOpen: (member: Member) => void
}) {
  return (
    <>
      <Avatar name={member.display_name} src={member.avatar_url} className={styles.avatar} />
      <div className={styles.nameBody}>
        <button
          type="button"
          className={styles.nameLine}
          aria-label={`Ver palpites de ${member.display_name}${isSelf ? ' (você)' : ''}`}
          onClick={(event) => {
            event.stopPropagation()
            onOpen(member)
          }}
        >
          <span className={styles.displayName}>{member.display_name}</span>
          {isSelf && <span className={styles.youTag}>(você)</span>}
        </button>
        {badge && (
          <span className={styles.sub} title={badge.title}>
            <span aria-hidden="true">{badge.label}</span>
            <span className="sr-only">{badge.title}</span>
          </span>
        )}
      </div>
    </>
  )
}
