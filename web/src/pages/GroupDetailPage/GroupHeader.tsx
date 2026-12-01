import { useRef } from 'react'
import { Menu } from '@base-ui/react/menu'
import { trackEvent } from '../../analytics/ga'
import {
  COMPETITION_TESTING_NOTICE_TEXT,
  showsCompetitionTestingNotice,
} from '../../lib/competitionTestingNotice'
import { positionLabel } from '../../lib/groupPosition'
import styles from './GroupDetailPage.module.css'

interface GroupHeaderProps {
  group: {
    name: string
    competition_id: string
    competition_name: string | null
    competition_testing_notice?: boolean
    member_count: number
    user_position: number | null
    user_points: number
  }
  isAdmin: boolean
  onOpenRename: () => void
  onOpenRules?: () => void
  onDeleteGroup: () => void
  deleting: boolean
  onLeaveGroup: () => void
  leaving: boolean
}

type GroupMenuProps = Omit<GroupHeaderProps, 'group'>

function StatItem({ value, label }: { value: string | number; label: string }) {
  return (
    <div className={styles.statItem}>
      <span className={styles.statValue}>{value}</span>
      <span className={styles.statLabel}>{label}</span>
    </div>
  )
}

function GroupMenu({
  isAdmin,
  onOpenRename,
  onOpenRules,
  onDeleteGroup,
  deleting,
  onLeaveGroup,
  leaving,
}: GroupMenuProps) {
  const triggerRef = useRef<HTMLButtonElement>(null)

  function fromTrigger(action: () => void) {
    return () => {
      triggerRef.current?.focus()
      action()
    }
  }

  return (
    <Menu.Root modal={false}>
      <Menu.Trigger ref={triggerRef} className={styles.kebabBtn} aria-label="Opções do grupo">
        ⋯
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner className={styles.menuPositioner} align="start" sideOffset={8}>
          <Menu.Popup className={styles.menu}>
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
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  )
}

export function GroupHeader({ group, ...menuProps }: GroupHeaderProps) {
  const showTestingNotice = showsCompetitionTestingNotice(group)
  return (
    <div className={styles.groupHeader}>
      <div className={styles.groupMeta}>
        <span className={styles.competition}>{group.competition_name ?? group.competition_id}</span>
        <div className={styles.groupNameRow}>
          <h1 className={styles.groupName}>{group.name}</h1>
          <GroupMenu {...menuProps} />
        </div>
        {showTestingNotice && (
          <p className={styles.testingNotice} role="status">
            {COMPETITION_TESTING_NOTICE_TEXT}
          </p>
        )}
      </div>
      <div className={styles.groupActions}>
        <div className={styles.stats}>
          <StatItem value={group.member_count} label="membros" />
          <StatItem value={positionLabel(group.user_position)} label="sua posição" />
          <StatItem value={group.user_points} label="pontos" />
        </div>
      </div>
    </div>
  )
}

export default GroupHeader
