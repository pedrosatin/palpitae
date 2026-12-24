import { matchPath } from 'react-router-dom'

export function loadDashboardPage() {
  return import('../pages/DashboardPage')
}

export function loadGroupDetailPage() {
  return import('../pages/GroupDetailPage')
}

export function authRouteKind(pathname: string): 'painel' | 'grupo' | null {
  if (matchPath('/grupos/:groupId', pathname)) return 'grupo'
  if (pathname === '/') return 'painel'
  return null
}
