import styles from './CheckIcon.module.css'

/** Marca de confirmação decorativa. O texto ao lado diz o estado. */
export default function CheckIcon({
  className,
  justSaved,
}: {
  className?: string
  justSaved?: boolean
}) {
  return (
    <svg
      className={[styles.icon, className].filter(Boolean).join(' ')}
      width="12"
      height="12"
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
      focusable="false"
      data-just-saved={justSaved || undefined}
    >
      <path
        d="M3 8.5l3.2 3.2L13 4.8"
        pathLength={100}
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}
