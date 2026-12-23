import type { MouseEvent, ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { trackEvent } from '../../analytics/ga'

interface HomeLinkProps {
  label: string
  className: string
  children: ReactNode
}

function handleClick(event: MouseEvent<HTMLAnchorElement>) {
  trackEvent('click_header_logo')
  const opensElsewhere = event.metaKey || event.ctrlKey || event.shiftKey || event.altKey
  if (!opensElsewhere) window.scrollTo(0, 0)
}

export default function HomeLink({ label, className, children }: HomeLinkProps) {
  return (
    <Link to="/" className={className} aria-label={label} onClick={handleClick}>
      {children}
    </Link>
  )
}
