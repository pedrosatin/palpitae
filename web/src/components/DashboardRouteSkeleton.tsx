import HeaderPlaceholder from './Header/HeaderPlaceholder'
import SkipLink, { MAIN_CONTENT_ID } from './SkipLink'
import DashboardSkeleton from '../pages/DashboardPage/DashboardSkeleton'
import dashboardStyles from '../pages/DashboardPage/DashboardPage.module.css'

export default function DashboardRouteSkeleton() {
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
