import { useState } from 'react'
import styles from './TeamCrest.module.css'

interface TeamCrestProps {
  src?: string | null
  shortName: string
  size?: 'sm' | 'md'
}

export default function TeamCrest({ src, shortName, size = 'md' }: TeamCrestProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null)

  if (src && src !== failedSrc) {
    return (
      <img
        className={`${styles.crest} ${styles[size]}`}
        src={src}
        alt={shortName}
        loading="lazy"
        onError={() => setFailedSrc(src)}
      />
    )
  }

  return (
    <span className={`${styles.fallback} ${styles[size]}`} aria-hidden="true">
      {shortName}
    </span>
  )
}
