import type { ReactNode } from 'react'
import styles from './ErrorState.module.css'

interface ErrorStateProps {
  message?: string
  children?: ReactNode
  className?: string
}

export default function ErrorState({
  message = 'Erro ao carregar. Tente novamente.',
  children,
  className,
}: ErrorStateProps) {
  return (
    <div role="alert" className={className ? `${styles.error} ${className}` : styles.error}>
      {children ?? message}
    </div>
  )
}
