import type { ReactNode } from 'react'
import HomeLink from '../../components/HomeLink'
import styles from './GroupDetailPage.module.css'

export default function GroupHeaderFrame({
  children,
  busy,
}: {
  children: ReactNode
  busy?: boolean
}) {
  return (
    <header className={styles.groupHeader} aria-busy={busy || undefined}>
      <div className={styles.groupBar}>
        <HomeLink label="Palpitaê: voltar aos grupos" className={styles.groupHome}>
          <img src="/Icon.svg" alt="" width="32" height="32" />
        </HomeLink>
        {children}
      </div>
    </header>
  )
}
