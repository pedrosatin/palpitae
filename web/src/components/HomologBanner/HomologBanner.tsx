import { config } from '../../config'
import styles from './HomologBanner.module.css'

/** Faixa do ambiente de homologação. No build da produção não renderiza nada. */
export default function HomologBanner({ enabled = config.homolog }: { enabled?: boolean }) {
  if (!enabled) return null
  return (
    <p className={styles.banner} data-testid="homolog-banner">
      HOMOLOGAÇÃO · dados fictícios
    </p>
  )
}
