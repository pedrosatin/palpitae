import type { ReactNode } from 'react'
import styles from './MembersTab.module.css'

function Identity({ avatar, children }: { avatar: ReactNode; children: ReactNode }) {
  return (
    <div className={styles.identity}>
      {avatar}
      <div className={styles.info}>{children}</div>
    </div>
  )
}

export function MemberRow({
  avatar,
  info,
  action,
}: {
  avatar: ReactNode
  info: ReactNode
  action?: ReactNode
}) {
  return (
    <li className={styles.item}>
      <Identity avatar={avatar}>{info}</Identity>
      {action}
    </li>
  )
}

export function RequestRow({
  avatar,
  info,
  actions,
}: {
  avatar: ReactNode
  info: ReactNode
  actions: ReactNode
}) {
  return (
    <div className={styles.requestItem}>
      <Identity avatar={avatar}>{info}</Identity>
      <div className={styles.requestActions}>{actions}</div>
    </div>
  )
}
