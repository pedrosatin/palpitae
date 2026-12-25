import { Link } from 'react-router-dom'
import Avatar from '../Avatar'
import Button from '../Button'
import HomeLink from '../HomeLink'
import LazyMenu from '../LazyMenu/LazyMenu'
import { ThemeMenuGroup } from '../MenuGroups/MenuGroups'
import { RememberShape } from '../Skeleton'
import { trackEvent } from '../../analytics/ga'
import { useTheme } from '../../hooks/useTheme'
import type { User } from '../../types'
import { headerMemory, HEADER_SCOPE } from './headerShape'
import styles from './Header.module.css'

interface HeaderProps {
  user: Omit<User, 'id'>
  onCreateGroup: () => void
  onJoinGroup: () => void
  onLogout: () => void
}

export default function Header({ user, onCreateGroup, onJoinGroup, onLogout }: HeaderProps) {
  const canCreateGroup = user.feature_flags?.create_group ?? false
  const displayName = user.nickname?.trim() || user.email
  const theme = useTheme()

  return (
    <header className={styles.header}>
      <RememberShape scope={HEADER_SCOPE} shape={headerMemory(canCreateGroup)} />
      <div className={styles.inner}>
        <HomeLink label="Ir para a home" className={styles.logoLink}>
          <img src="/logo-text.svg" alt="Palpitae" className={styles.logo} />
        </HomeLink>

        <div className={styles.actions}>
          <Button
            variant="ghost"
            className={`${styles.actionButton} ${styles.joinButton}`}
            onClick={() => {
              trackEvent('click_header_entrar_grupo')
              onJoinGroup()
            }}
          >
            Entrar com código
          </Button>
          {canCreateGroup && (
            <Button
              variant="primary"
              className={styles.actionButton}
              onClick={() => {
                trackEvent('click_header_criar_grupo')
                onCreateGroup()
              }}
            >
              Criar grupo
            </Button>
          )}

          <div className={styles.userMenu}>
            <LazyMenu
              triggerClassName={styles.userMenuTrigger}
              triggerAriaLabel={`Menu de ${displayName}`}
              positionerClassName={styles.positioner}
              popupClassName={styles.dropdown}
              align="end"
              sideOffset={8}
              onOpenChange={(open) => {
                if (open) trackEvent('click_header_user_menu')
              }}
              triggerChildren={
                <>
                  <Avatar
                    name={displayName}
                    src={user.avatar_url}
                    className={styles.avatar}
                    fallbackClassName={styles.avatarFallback}
                  />
                  <span className={styles.nickname}>{displayName}</span>
                  <span className={styles.chevron} aria-hidden="true">
                    ▾
                  </span>
                </>
              }
              renderItems={(Menu) => (
                <>
                  <Menu.LinkItem
                    className={styles.dropdownItem}
                    closeOnClick
                    render={<Link to="/configuracoes" />}
                    onClick={() => trackEvent('click_header_configuracoes')}
                  >
                    Configurações
                  </Menu.LinkItem>
                  <ThemeMenuGroup Menu={Menu} theme={theme} itemClassName={styles.dropdownItem} />
                  <Menu.Item
                    className={styles.dropdownItem}
                    onClick={() => {
                      trackEvent('click_header_logout')
                      onLogout()
                    }}
                  >
                    Sair
                  </Menu.Item>
                </>
              )}
            />
          </div>
        </div>
      </div>
    </header>
  )
}
