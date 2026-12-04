import type { ReactNode } from 'react'
import styles from './StableLabel.module.css'

export default function StableLabel({
  children,
  reserve,
}: {
  children: ReactNode
  reserve: string | readonly [string, string]
}) {
  const [first, second = ''] = typeof reserve === 'string' ? [reserve] : reserve
  return (
    <span className={styles.root} data-reserve={first} data-reserve-alt={second}>
      <span className={styles.label}>{children}</span>
    </span>
  )
}
