import Tooltip from '../Tooltip/Tooltip'
import { useTooltip } from '../Tooltip/useTooltip'
import styles from './PenaltyBadge.module.css'

/** Shared shootout ball mark — used wherever a penalty winner is shown. */
export function BallIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      width="1em"
      height="1em"
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      <circle cx="8" cy="8" r="7" stroke="currentColor" />
      <path
        d="M8 4.5 11.3 7l-1.2 3.8H5.9L4.7 7 8 4.5Z"
        fill="currentColor"
      />
      <path d="M8 4.5V1M11.3 7l3.4-1M10.1 10.8l2 2.8M5.9 10.8l-2 2.8M4.7 7l-3.4-1" stroke="currentColor" />
    </svg>
  )
}

interface PenaltyBadgeProps {
  team: string
  tooltip: string
  variant?: 'subtle' | 'accent'
  onActivate?: () => void
  disabled?: boolean
  className?: string
}

export default function PenaltyBadge({
  team,
  tooltip,
  variant = 'subtle',
  onActivate,
  disabled,
  className,
}: PenaltyBadgeProps) {
  const { open, toggle, containerRef, tooltipId, triggerProps } = useTooltip()

  function handleClick() {
    if (onActivate) onActivate()
    else toggle()
  }

  return (
    <span className={`${styles.container} ${className ?? ''}`} ref={containerRef}>
      <button
        type="button"
        className={`${styles.badge} ${variant === 'accent' ? styles.accent : styles.subtle}`}
        onClick={handleClick}
        disabled={disabled}
        aria-label={`Pênaltis: ${team}. ${tooltip}`}
        {...(onActivate ? {} : triggerProps)}
      >
        <BallIcon />
        {team}
      </button>
      {open && (
        <Tooltip id={tooltipId} className={styles.tooltip}>
          {tooltip}
        </Tooltip>
      )}
    </span>
  )
}
