import { matchPath, useLocation } from 'react-router-dom'
import SkipLink, { MAIN_CONTENT_ID } from './SkipLink'
import { useMediaQuery } from '../hooks/useMediaQuery'
import GroupHeaderPlaceholder from '../pages/GroupDetailPage/GroupHeaderPlaceholder'
import GroupLoading from '../pages/GroupDetailPage/GroupLoading'
import groupStyles from '../pages/GroupDetailPage/GroupDetailPage.module.css'
import { parseTab } from '../pages/GroupDetailPage/types'

const RANKING_COLUMN_QUERY = '(min-width: 70em)'

export default function GroupRouteSkeleton() {
  const location = useLocation()
  const groupMatch = matchPath('/grupos/:groupId', location.pathname)
  const rankingColumn = useMediaQuery(RANKING_COLUMN_QUERY)
  const groupId = groupMatch?.params.groupId ?? ''
  const requestedTab = parseTab(new URLSearchParams(location.search).get('tab'))
  const activeTab = rankingColumn && requestedTab === 'leaderboard' ? 'predictions' : requestedTab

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
