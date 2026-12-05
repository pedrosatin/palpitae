import { Link } from 'react-router-dom'
import Avatar from '../Avatar'
import Button from '../Button'
import LazyMenu from '../LazyMenu/LazyMenu'
import { trackEvent } from '../../analytics/ga'
import { useTheme } from '../../hooks/useTheme'
import { THEME_LABELS, THEME_PREFERENCES, type ThemePreference } from '../../lib/theme'
import type { User } from '../../types'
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
  const { preference, setPreference } = useTheme()

  function handleThemeChange(next: ThemePreference) {
    if (next === preference) return
    trackEvent('click_header_tema', { theme: next })
    setPreference(next)
  }

  return (
    <header className={styles.header}>
      <div className={styles.inner}>
        <a
          href="/"
          className={styles.logoLink}
          aria-label="Ir para a home"
          onClick={() => trackEvent('click_header_logo')}
        >
          <img src="/logo-text.svg" alt="Palpitae" className={styles.logo} />
        </a>

        <div className={styles.actions}>
          <Button
            variant="ghost"
            className={`${styles.actionButton} ${styles.joinButton}`}
            onClick={() => {
              trackEvent('click_header_entrar_grupo')
              onJoinGroup()
            }}
          >
            Usar código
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
                  <Menu.Group className={styles.themeGroup}>
                    <Menu.GroupLabel className={styles.themeGroupLabel}>Tema</Menu.GroupLabel>
                    <Menu.RadioGroup
                      value={preference}
                      onValueChange={(value) => handleThemeChange(value as ThemePreference)}
                    >
                      {THEME_PREFERENCES.map((option) => (
                        <Menu.RadioItem
                          key={option}
                          value={option}
                          label={THEME_LABELS[option]}
                          className={styles.dropdownItem}
                          closeOnClick
                        >
                          {THEME_LABELS[option]}
                        </Menu.RadioItem>
                      ))}
                    </Menu.RadioGroup>
                  </Menu.Group>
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
