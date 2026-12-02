import { useState } from 'react'
import { graphemes } from '../../lib/graphemes'
import styles from './Avatar.module.css'

interface AvatarProps {
  name: string
  src?: string | null
  className?: string
  fallbackClassName?: string
}

/**
 * Foto do usuário ou, sem foto ou com foto quebrada, a inicial do nome.
 * É decorativo, porque o nome já aparece ao lado, e fica fora da árvore de
 * acessibilidade. O tamanho padrão é 2rem e muda com `--avatar-size`,
 * `--avatar-font-size` e `--avatar-color` na classe de quem usa.
 */
export default function Avatar({ name, src, className, fallbackClassName }: AvatarProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null)

  if (src && src !== failedSrc) {
    return (
      <img
        src={src}
        alt=""
        className={[styles.photo, className].filter(Boolean).join(' ')}
        onError={() => setFailedSrc(src)}
      />
    )
  }

  return (
    <span
      className={[styles.fallback, className, fallbackClassName].filter(Boolean).join(' ')}
      aria-hidden="true"
    >
      {graphemes(name.trim())[0]?.toLocaleUpperCase('pt-BR')}
    </span>
  )
}
