import styles from './GoogleDataNotice.module.css'

/**
 * Aviso exibido antes do botão do Google em /entrar e no convite. O texto segue
 * os escopos pedidos em api/src/auth/google.ts (openid email profile), a regra
 * de visibilidade de GET /predictions/group e a seção "Dados da conta" da
 * política em web/build/privacy.ts.
 */
export default function GoogleDataNotice() {
  return (
    <div className={styles.notice}>
      <p className={styles.text}>
        Para entrar, você precisa de uma conta Google. O Google envia ao Palpitae seu nome, e-mail,
        foto de perfil e o identificador da conta. Nada é publicado na sua conta Google, e seus
        palpites só aparecem para quem participa dos seus grupos.
      </p>
      <a href="/privacidade" className={styles.link}>
        Como usamos seus dados
      </a>
    </div>
  )
}
