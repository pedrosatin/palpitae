import { useRef, useSyncExternalStore, type ReactNode, type MouseEvent } from 'react'
import { Link } from 'react-router-dom'
import Avatar from '../../components/Avatar'
import Button from '../../components/Button'
import type { User } from './types'
import { trackEvent } from '../../analytics/ga'
import LazyMenu from '../../components/LazyMenu/LazyMenu'
import { MenuSection, ThemeMenuGroup } from '../../components/MenuGroups/MenuGroups'
import { useTheme } from '../../hooks/useTheme'
import {
  COMPETITION_TESTING_NOTICE_TEXT,
  showsCompetitionTestingNotice,
} from '../../lib/competitionTestingNotice'
import { positionLabel } from '../../lib/groupPosition'
import { formatPoints } from '../../lib/formatPoints'
import { MoreIcon } from '../../components/Icons/Icons'
import type { BaseUiOverlays } from '../../lib/loadBaseUiOverlays'
import styles from './GroupDetailPage.module.css'

export interface GroupAccount {
  user: User
  onLogout: () => void
  onCreate: () => void
  onJoin: () => void
}

const desktopQuery = '(min-width: 900px)'

function subscribeToDesktop(onChange: () => void) {
  const query = window.matchMedia?.(desktopQuery)
  query?.addEventListener('change', onChange)
  return () => query?.removeEventListener('change', onChange)
}

function isDesktopViewport() {
  return window.matchMedia?.(desktopQuery).matches ?? false
}

interface GroupHeaderProps {
  group: {
    name: string
    competition_id: string
    competition_name: string | null
    competition_testing_notice?: boolean
    user_position: number | null
    user_points: number
  }
  tabs?: ReactNode
  membersHref?: string
  membersActive?: boolean
  onMembersClick?: (event: MouseEvent<HTMLAnchorElement>) => void
  pendingCount?: number
  onOpenInvite?: () => void
  account?: GroupAccount
  isAdmin: boolean
  onOpenRename: () => void
  onOpenRules?: () => void
  onContinueSeason?: () => void
  continueSeasonLabel?: string
  onDeleteGroup: () => void
  deleting: boolean
  onLeaveGroup: () => void
  leaving: boolean
}

type GroupMenuProps = Omit<GroupHeaderProps, 'group' | 'tabs' | 'onOpenInvite'> & { name: string }

function GroupMenu({
  name,
  membersHref,
  membersActive,
  onMembersClick,
  pendingCount = 0,
  account,
  isAdmin,
  onOpenRename,
  onOpenRules,
  onContinueSeason,
  continueSeasonLabel,
  onDeleteGroup,
  deleting,
  onLeaveGroup,
  leaving,
}: GroupMenuProps) {
  const triggerRef = useRef<HTMLButtonElement>(null)
  const desktop = useSyncExternalStore(subscribeToDesktop, isDesktopViewport, () => false)
  const theme = useTheme()

  function fromTrigger(action: () => void) {
    return () => {
      triggerRef.current?.focus()
      action()
    }
  }

  const pendingLabel =
    pendingCount === 1 ? '1 pedido pendente' : `${pendingCount} pedidos pendentes`

  return (
    <LazyMenu
      triggerRef={triggerRef}
      triggerClassName={styles.kebabBtn}
      triggerAriaLabel={pendingCount ? `Opções do grupo, ${pendingLabel}` : 'Opções do grupo'}
      triggerChildren={
        <>
          <MoreIcon />
          {pendingCount > 0 && (
            <span className={styles.pendingBadge} aria-hidden="true">
              {pendingCount}
            </span>
          )}
        </>
      }
      positionerClassName={styles.menuPositioner}
      popupClassName={styles.menu}
      align="end"
      sideOffset={8}
      renderItems={(Menu) => (
        <>
          <MenuSection Menu={Menu} label="Grupo" labelClassName={styles.menuLabel}>
            <div className={styles.menuGroupName}>{name}</div>
            {membersHref && (
              <Menu.LinkItem
                className={styles.menuItemNeutral}
                closeOnClick
                render={
                  <a
                    href={membersHref}
                    onClick={onMembersClick}
                    aria-current={membersActive ? 'page' : undefined}
                  />
                }
              >
                Membros{pendingCount > 0 && ` · ${pendingLabel}`}
              </Menu.LinkItem>
            )}
            {onOpenRules && (
              <Menu.Item
                className={styles.menuItemNeutral}
                onClick={fromTrigger(() => {
                  trackEvent('click_group_detail_regras')
                  onOpenRules()
                })}
              >
                Regras do grupo
              </Menu.Item>
            )}
            {isAdmin ? (
              <>
                {onContinueSeason && (
                  <Menu.Item
                    className={styles.menuItemNeutral}
                    onClick={fromTrigger(onContinueSeason)}
                  >
                    {continueSeasonLabel ?? 'Continuar na próxima temporada'}
                  </Menu.Item>
                )}
                <Menu.Item className={styles.menuItemNeutral} onClick={fromTrigger(onOpenRename)}>
                  Configurações do grupo
                </Menu.Item>
                <Menu.Item
                  className={styles.menuItem}
                  onClick={fromTrigger(onDeleteGroup)}
                  disabled={deleting}
                >
                  {deleting ? 'Excluindo...' : 'Excluir grupo'}
                </Menu.Item>
              </>
            ) : (
              <Menu.Item
                className={styles.menuItem}
                onClick={fromTrigger(onLeaveGroup)}
                disabled={leaving}
              >
                {leaving ? 'Saindo...' : 'Sair do grupo'}
              </Menu.Item>
            )}
          </MenuSection>
          {account && (
            <MenuSection Menu={Menu} label="Conta" labelClassName={styles.menuLabel}>
              <Menu.Item
                className={styles.menuItemNeutral}
                onClick={fromTrigger(() => {
                  trackEvent('click_header_entrar_grupo')
                  account.onJoin()
                })}
              >
                Entrar com código
              </Menu.Item>
              {account.user.feature_flags?.create_group && (
                <Menu.Item
                  className={styles.menuItemNeutral}
                  onClick={fromTrigger(() => {
                    trackEvent('click_header_criar_grupo')
                    account.onCreate()
                  })}
                >
                  Criar grupo
                </Menu.Item>
              )}
              <AccountMenuItems
                Menu={Menu}
                theme={theme}
                onLogout={account.onLogout}
                themeOnly={desktop}
              />
            </MenuSection>
          )}
        </>
      )}
    />
  )
}

function AccountMenuItems({
  Menu,
  theme,
  onLogout,
  themeOnly = false,
}: {
  Menu: BaseUiOverlays['Menu']
  theme: ReturnType<typeof useTheme>
  onLogout: () => void
  themeOnly?: boolean
}) {
  return (
    <>
      {!themeOnly && (
        <Menu.LinkItem
          className={styles.menuItemNeutral}
          closeOnClick
          render={<Link to="/configuracoes" />}
          onClick={() => trackEvent('click_header_configuracoes')}
        >
          Configurações
        </Menu.LinkItem>
      )}
      <ThemeMenuGroup
        Menu={Menu}
        theme={theme}
        itemClassName={styles.menuItemNeutral}
        labelClassName={styles.menuLabel}
      />
      {!themeOnly && (
        <Menu.Item
          className={styles.menuItemNeutral}
          onClick={() => {
            trackEvent('click_header_logout')
            onLogout()
          }}
        >
          Sair
        </Menu.Item>
      )}
    </>
  )
}

function AccountMenu({ account }: { account: GroupAccount }) {
  const name = account.user.nickname?.trim() || account.user.email
  const theme = useTheme()
  return (
    <div className={styles.desktopAccount}>
      <LazyMenu
        triggerClassName={styles.kebabBtn}
        triggerAriaLabel={`Menu de ${name}`}
        triggerChildren={
          <Avatar name={name} src={account.user.avatar_url} className={styles.avatar} />
        }
        positionerClassName={styles.menuPositioner}
        popupClassName={styles.menu}
        align="end"
        onOpenChange={(open) => {
          if (open) trackEvent('click_header_user_menu')
        }}
        renderItems={(Menu) => (
          <AccountMenuItems Menu={Menu} theme={theme} onLogout={account.onLogout} />
        )}
      />
    </div>
  )
}

function GroupHeaderFrame({ children, busy }: { children: ReactNode; busy?: boolean }) {
  return (
    <header className={styles.groupHeader} aria-busy={busy || undefined}>
      <div className={styles.groupBar}>
        <a
          href="/"
          className={styles.groupHome}
          aria-label="Palpitaê: voltar aos grupos"
          onClick={() => trackEvent('click_header_logo')}
        >
          <img src="/Icon.svg" alt="" width="32" height="32" />
        </a>
        {children}
      </div>
    </header>
  )
}

export function GroupHeaderPlaceholder() {
  return (
    <GroupHeaderFrame busy>
      <div className={styles.groupMeta} aria-hidden="true">
        <div className={styles.groupName}>&nbsp;</div>
        <div className={styles.competition}>&nbsp;</div>
      </div>
      <div className={styles.tabs} aria-hidden="true" />
    </GroupHeaderFrame>
  )
}

export function GroupHeader({ group, tabs, onOpenInvite, ...menuProps }: GroupHeaderProps) {
  const summary = `${positionLabel(group.user_position ?? null)} · ${formatPoints(group.user_points ?? 0)} pts · ${group.competition_name ?? group.competition_id}`
  return (
    <GroupHeaderFrame>
      <div className={styles.groupMeta}>
        <h1 className={styles.groupName} title={group.name}>
          {group.name}
        </h1>
        <p className={styles.competition} title={summary}>
          {summary}
        </p>
      </div>
      {tabs}
      {onOpenInvite && (
        <Button
          className={styles.inviteButton}
          aria-haspopup="dialog"
          onClick={(event) => {
            event.currentTarget.focus()
            onOpenInvite()
          }}
        >
          Convidar
        </Button>
      )}
      <GroupMenu {...menuProps} name={group.name} />
      {menuProps.account && <AccountMenu account={menuProps.account} />}
    </GroupHeaderFrame>
  )
}

export function GroupTestingNotice({ group }: { group: GroupHeaderProps['group'] }) {
  if (!showsCompetitionTestingNotice(group)) return null
  return (
    <p className={styles.testingNotice} role="status">
      {COMPETITION_TESTING_NOTICE_TEXT}
    </p>
  )
}

export default GroupHeader
