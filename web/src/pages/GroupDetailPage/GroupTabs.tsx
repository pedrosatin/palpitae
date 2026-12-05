import type { MouseEvent } from 'react'
import { TAB_LABELS, type Tab } from './types'
import styles from './GroupDetailPage.module.css'

interface GroupTabsProps {
  activeTab: Tab
  showStandings: boolean
  tabHref: (tab: Tab) => string
  onTabClick: (e: MouseEvent<HTMLAnchorElement>, tab: Tab) => void
}

const primaryTabs: Tab[] = ['predictions', 'leaderboard', 'group-picks']

export default function GroupTabs({
  activeTab,
  showStandings,
  tabHref,
  onTabClick,
}: GroupTabsProps) {
  const tabs = showStandings ? [...primaryTabs, 'standings' as const] : primaryTabs
  return (
    <nav aria-label="Abas do grupo" className={styles.tabs} data-testid="group-tabs">
      {tabs.map((tab) => (
        <a
          key={tab}
          href={tabHref(tab)}
          className={styles.tab}
          aria-current={activeTab === tab ? 'page' : undefined}
          onClick={(event) => onTabClick(event, tab)}
        >
          {TAB_LABELS[tab]}
        </a>
      ))}
    </nav>
  )
}
