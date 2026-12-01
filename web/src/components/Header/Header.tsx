import { Menu } from '@base-ui/react/menu'
import { Link } from 'react-router-dom'
import Avatar from '../Avatar'
import Button from '../Button'
import { trackEvent } from '../../analytics/ga'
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
            variant="secondary"
            className={styles.actionButton}
            onClick={() => {
              trackEvent('click_header_entrar_grupo')
              onJoinGroup()
            }}
          >
            <LogInIcon className={styles.actionIcon} />
            <span className="sr-only-mobile">Entrar em grupo</span>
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
              <PlusIcon className={styles.actionIcon} />
              <span className="sr-only-mobile">Criar grupo</span>
            </Button>
          )}

          <div className={styles.userMenu}>
            <Menu.Root
              modal={false}
              onOpenChange={(open) => {
                if (open) trackEvent('click_header_user_menu')
              }}
            >
              <Menu.Trigger
                className={styles.userMenuTrigger}
                aria-label={`Menu de ${displayName}`}
              >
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
              </Menu.Trigger>
              <Menu.Portal>
                <Menu.Positioner className={styles.positioner} align="end" sideOffset={8}>
                  <Menu.Popup className={styles.dropdown}>
                    <Menu.LinkItem
                      className={styles.dropdownItem}
                      closeOnClick
                      render={<Link to="/configuracoes" />}
                      onClick={() => trackEvent('click_header_configuracoes')}
                    >
                      Configurações
                    </Menu.LinkItem>
                    <Menu.Item
                      className={styles.dropdownItem}
                      onClick={() => {
                        trackEvent('click_header_logout')
                        onLogout()
                      }}
                    >
                      Sair
                    </Menu.Item>
                  </Menu.Popup>
                </Menu.Positioner>
              </Menu.Portal>
            </Menu.Root>
          </div>
        </div>
      </div>
    </header>
  )
}

function LogInIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4" />
      <polyline points="10 17 15 12 10 7" />
      <line x1="15" y1="12" x2="3" y2="12" />
    </svg>
  )
}

function PlusIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <line x1="12" y1="5" x2="12" y2="19" />
      <line x1="5" y1="12" x2="19" y2="12" />
    </svg>
  )
}
