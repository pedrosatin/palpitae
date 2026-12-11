import { useId, useState, type ReactNode } from 'react'
import Collapse from '../Collapse'
import { ChevronRightIcon } from '../Icons/Icons'
import styles from './SharePanel.module.css'

interface SharePanelProps {
  label: string
  title: string
  meta?: ReactNode
  action?: ReactNode
  status?: ReactNode
  busy?: boolean
  highlight?: boolean
  onToggle?: (expanded: boolean) => void
  children: ReactNode
}

export default function SharePanel({
  label,
  title,
  meta,
  action,
  status,
  busy,
  highlight = false,
  onToggle,
  children,
}: SharePanelProps) {
  const [expanded, setExpanded] = useState(false)
  const bodyId = useId()

  function toggle() {
    const next = !expanded
    setExpanded(next)
    onToggle?.(next)
  }

  return (
    <section
      className={highlight ? `${styles.panel} ${styles.highlight}` : styles.panel}
      aria-label={label}
      aria-busy={busy || undefined}
    >
      <div className={styles.header}>
        <h3 className={styles.heading}>
          <button
            type="button"
            className={styles.toggle}
            aria-expanded={expanded}
            aria-controls={bodyId}
            onClick={toggle}
          >
            <span className={styles.text}>
              <span className={styles.title}>{title}</span>
              {meta && (
                <span className={styles.meta} title={typeof meta === 'string' ? meta : undefined}>
                  {meta}
                </span>
              )}
            </span>
            <span className={styles.chevron} data-expanded={expanded || undefined}>
              <ChevronRightIcon />
            </span>
          </button>
        </h3>
        {action && <div className={styles.action}>{action}</div>}
      </div>
      {status}
      <Collapse id={bodyId} open={expanded} unmountOnExit={false}>
        <div className={styles.body} inert={!expanded || undefined}>
          {children}
        </div>
      </Collapse>
    </section>
  )
}
