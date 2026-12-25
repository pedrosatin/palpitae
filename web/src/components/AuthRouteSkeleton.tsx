import { matchPath, useLocation } from 'react-router-dom'
import HeaderPlaceholder from './Header/HeaderPlaceholder'
import SkipLink, { MAIN_CONTENT_ID } from './SkipLink'
import { useMediaQuery } from '../hooks/useMediaQuery'
import DashboardSkeleton from '../pages/DashboardPage/DashboardSkeleton'
import dashboardStyles from '../pages/DashboardPage/DashboardPage.module.css'
import GroupHeaderPlaceholder from '../pages/GroupDetailPage/GroupHeaderPlaceholder'
import GroupLoading from '../pages/GroupDetailPage/GroupLoading'
import groupStyles from '../pages/GroupDetailPage/GroupDetailPage.module.css'
import { parseTab } from '../pages/GroupDetailPage/types'

const RANKING_COLUMN_QUERY = '(min-width: 70em)'

export default function AuthRouteSkeleton() {
  const location = useLocation()
  const groupMatch = matchPath('/grupos/:groupId', location.pathname)
  const rankingColumn = useMediaQuery(RANKING_COLUMN_QUERY)

  if (groupMatch?.params.groupId) {
    const groupId = groupMatch.params.groupId
    const requestedTab = parseTab(new URLSearchParams(location.search).get('tab'))
    const activeTab =
      rankingColumn && requestedTab === 'leaderboard' ? 'predictions' : requestedTab
    return (
      <>
        <SkipLink />
        <GroupHeaderPlaceholder groupId={groupId} />
        <main id={MAIN_CONTENT_ID} tabIndex={-1} className={groupStyles.root}>
          <GroupLoading
            groupId={groupId}
            userId=""
            tab={activeTab}
            rankingColumn={rankingColumn}
            requestedTab={requestedTab}
          />
        </main>
      </>
    )
  }

  return (
    <div className={dashboardStyles.root}>
      <SkipLink />
      <HeaderPlaceholder />
      <main id={MAIN_CONTENT_ID} tabIndex={-1} className={dashboardStyles.main}>
        <DashboardSkeleton canCreateGroup={false} showPasskeyOffer />
      </main>
    </div>
  )
}
