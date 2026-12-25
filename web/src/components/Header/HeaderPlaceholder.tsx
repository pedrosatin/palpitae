import Button from '../Button'
import HomeLink from '../HomeLink'
import { remembersCreateGroup } from './headerShape'
import styles from './Header.module.css'

export default function HeaderPlaceholder() {
  return (
    <header className={styles.header} aria-busy="true">
      <div className={styles.inner}>
        <HomeLink label="Ir para a home" className={styles.logoLink}>
          <img src="/logo-text.svg" alt="Palpitae" className={styles.logo} />
        </HomeLink>
        <div className={`${styles.actions} ${styles.reserved}`} aria-hidden="true">
          <Button variant="ghost" className={`${styles.actionButton} ${styles.joinButton}`}>
            Entrar com código
          </Button>
          {remembersCreateGroup() && (
            <Button variant="primary" className={styles.actionButton}>
              Criar grupo
            </Button>
          )}
          <span className={styles.userMenuTrigger}>
            <span className={styles.avatar} />
          </span>
        </div>
      </div>
    </header>
  )
}
