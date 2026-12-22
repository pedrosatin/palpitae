import styles from './SkipLink.module.css'

export const MAIN_CONTENT_ID = 'conteudo'

export default function SkipLink() {
  return (
    <a className={styles.skip} href={`#${MAIN_CONTENT_ID}`}>
      Ir para o conteúdo
    </a>
  )
}
