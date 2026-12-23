import type { ReactNode } from 'react'
import { ChevronRightIcon } from '../Icons/Icons'
import styles from './GroupCard.module.css'

export default function GroupRowBody({
  children,
  aside,
}: {
  children: ReactNode
  aside?: ReactNode
}) {
  return (
    <>
      <div className={styles.details}>{children}</div>
      {aside}
      <span aria-hidden="true" className={styles.chevron}>
        <ChevronRightIcon />
      </span>
    </>
  )
}
