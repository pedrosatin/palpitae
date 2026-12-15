import { useState, type MouseEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { markLoginStarted } from '../../analytics/funnel'
import { trackEvent } from '../../analytics/ga'
import ErrorState from '../../components/ErrorState'
import GoogleLoginButton from '../../components/GoogleLoginButton'
import type { CompleteOneTap } from '../../components/PublicEntry/GoogleOneTap'
import { CONTACT_EMAIL } from '../../lib/contact'
import { EMAIL_CONFLICT_NOTICE, googleLoginTarget } from '../../lib/loginRedirect'
import { prefetchImmediateLoginOptions, tryImmediatePasskeyLogin } from '../../lib/passkeys'
import SkipLink, { MAIN_CONTENT_ID } from '../../components/SkipLink'
import styles from './LandingPage.module.css'
import { LANDING_GUIDE_LINKS } from './guideLinks'
import { catalogEyebrow, catalogFaqAnswer, groupCatalog } from './competitionCatalog'

/**
 * Public landing page — the marketing/preview face of Palpitae shown to
 * unauthenticated visitors who want to know what to expect before logging in.
 *
 * It showcases round predictions, ranking and groups with phone screenshots
 * before Google OAuth, and funnels visitors to login. No authenticated data is
 * fetched here.
 *
 * Screenshots live in /public/screenshots/ and are served statically.
 */
export default function LandingPage({
  emailConflict = false,
  completeSignIn,
}: {
  emailConflict?: boolean
  completeSignIn?: CompleteOneTap
} = {}) {
  return (
    <div className={styles.root}>
      <SkipLink />
      <Header completeSignIn={completeSignIn} />
      <main id={MAIN_CONTENT_ID} tabIndex={-1}>
        <Hero emailConflict={emailConflict} />
        <Features />
        <Competitions />
        <Scoring />
        <Faq />
        <Guides />
        <Cta />
      </main>
      <Footer />
    </div>
  )
}

function Header({ completeSignIn }: { completeSignIn?: CompleteOneTap }) {
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)

  async function handleEntrar(event: MouseEvent<HTMLAnchorElement>) {
    trackEvent('click_nav_entrar')
    if (!completeSignIn) return
    event.preventDefault()
    if (busy) return
    setBusy(true)
    try {
      const result = await tryImmediatePasskeyLogin()
      if (result === 'ok') {
        trackEvent('passkey_quick_signin', { result: 'success' })
        markLoginStarted('passkey')
        const destination = googleLoginTarget(window.location.pathname, window.location.search)
        await completeSignIn(destination, () => true)
        return
      }
      trackEvent('passkey_quick_signin', { result: 'fallback' })
      void navigate('/entrar')
    } finally {
      setBusy(false)
    }
  }

  return (
    <header className={styles.nav}>
      <div className={styles.navInner}>
        <Link to="/" className={styles.brand} onClick={() => trackEvent('click_landing_brand')}>
          <img
            src="/logo-text.svg"
            alt="Palpitae"
            width={110}
            height={28}
            className={styles.brandLogo}
          />
        </Link>
        <nav className={styles.navLinks}>
          <a
            href="#recursos"
            className={styles.navLink}
            onClick={() => trackEvent('click_nav_recursos')}
          >
            Recursos
          </a>
          <a
            href="#pontuacao"
            className={styles.navLink}
            onClick={() => trackEvent('click_nav_pontuacao')}
          >
            Pontuação
          </a>
          <a
            href="#guias"
            className={styles.navLink}
            onClick={() => trackEvent('click_nav_guias')}
          >
            Guias
          </a>
          <a href="#faq" className={styles.navLink} onClick={() => trackEvent('click_nav_faq')}>
            Dúvidas
          </a>
          <Link
            to="/entrar"
            className={styles.navCta}
            onClick={(event) => void handleEntrar(event)}
            onPointerEnter={() => {
              if (completeSignIn) prefetchImmediateLoginOptions()
            }}
            onPointerDown={() => {
              if (completeSignIn) prefetchImmediateLoginOptions()
            }}
            onFocus={() => {
              if (completeSignIn) prefetchImmediateLoginOptions()
            }}
            aria-disabled={busy || undefined}
          >
            Entrar
          </Link>
        </nav>
      </div>
    </header>
  )
}

function Hero({ emailConflict }: { emailConflict: boolean }) {
  return (
    <section className={styles.hero}>
      <div className={styles.heroCopy}>
        <h1 className={styles.heroTitle}>Bolões de futebol com seus amigos</h1>
        <p className={styles.heroSubtitle}>
          Grátis, sem apostas, entre amigos. Crie grupos privados, dê seus palpites rodada a rodada
          e dispute o topo da classificação.
        </p>
        {emailConflict && <ErrorState message={EMAIL_CONFLICT_NOTICE} />}
        <div className={styles.heroActions}>
          <div className={styles.googleAction}>
            <GoogleLoginButton />
          </div>
          <a
            href="#recursos"
            className={styles.secondaryAction}
            onClick={() => trackEvent('click_hero_ver_como_funciona')}
          >
            Ver como funciona ↓
          </a>
        </div>
      </div>

      <Shot
        src="/screenshots/palpites.png"
        alt="Tela de palpites de uma rodada no celular: cada jogo com os escudos dos times e botões de menos e mais para ajustar o placar, e o botão Salvar 1 palpite no fim da tela"
        width={360}
        height={524}
        loading="eager"
        fetchPriority="high"
      />
    </section>
  )
}

function Features() {
  return (
    <section id="recursos" className={styles.section} aria-labelledby="recursos-titulo">
      <h2 id="recursos-titulo" className={styles.sectionTitle}>
        Dê seus palpites rodada a rodada
      </h2>
      <p className={styles.sectionLead}>
        Ajuste o placar de cada jogo e salve a rodada num toque, com o botão no fim da tela. Se você
        já joga o mesmo campeonato em outro grupo do Palpitae, dá para importar os palpites.
      </p>
      <div className={styles.features}>
        <Feature
          title="Veja a classificação do grupo ao vivo"
          description="Posição, pontos da rodada, total e placares exatos ficam legíveis no celular."
          shot="/screenshots/ranking.png"
          shotAlt="Ranking do bolão no celular, com Marina, Rafa, Bia e outros participantes, pontos da rodada, total e placares exatos"
          shotHeight={450}
        />
        <Feature
          title="Crie ou entre em grupos privados"
          description="Monte um bolão com a galera em segundos e compartilhe um código ou link de convite. Dá para entrar no meio da temporada: você começa com 0 pontos no que já passou e disputa só as rodadas ainda abertas."
          shot="/screenshots/grupos.png"
          shotAlt="Tela de grupos do Palpitae no celular, com os palpites que faltam, o próximo prazo e a posição em cada bolão"
          shotHeight={444}
        />
      </div>
      <p className={styles.shotsNote}>As telas usam nomes e placares fictícios.</p>
    </section>
  )
}

function Feature({
  title,
  description,
  shot,
  shotAlt,
  shotHeight,
}: {
  title: string
  description: string
  shot: string
  shotAlt: string
  shotHeight: number
}) {
  return (
    <article className={styles.feature}>
      <h3 className={styles.featureTitle}>{title}</h3>
      <p className={styles.featureDesc}>{description}</p>
      <Shot src={shot} alt={shotAlt} width={360} height={shotHeight} loading="lazy" />
    </article>
  )
}

function Competitions() {
  return (
    <section id="campeonatos" className={styles.section} aria-labelledby="campeonatos-titulo">
      <h2 id="campeonatos-titulo" className={styles.sectionTitle}>
        Escolha o campeonato do seu bolão
      </h2>
      <p className={styles.sectionLead}>
        {catalogEyebrow()}. Cada grupo acompanha um campeonato.
      </p>
      <div className={`${styles.block} ${styles.competitionGroups}`}>
        {groupCatalog().map((group) => (
          <div key={group.region} className={styles.competitionGroup}>
            <h3 className={styles.competitionRegion}>{group.label}</h3>
            <ul className={styles.competitionList}>
              {group.names.map((name) => (
                <li key={name}>{name}</li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </section>
  )
}

function Scoring() {
  return (
    <section id="pontuacao" className={styles.section} aria-labelledby="pontuacao-titulo">
      <h2 id="pontuacao-titulo" className={styles.sectionTitle}>
        Cravou o placar, leva mais
      </h2>
      <p className={styles.sectionLead}>
        Cada jogo vale pontos conforme o quanto você chegou perto do resultado real.
      </p>
      <ul className={styles.block}>
        <ScoringRow
          points="3"
          title="Placar exato"
          description="Você acertou os gols dos dois times, como em um 2 a 1 cravado."
        />
        <ScoringRow
          points="1"
          title="Resultado certo"
          description="Errou o placar, mas acertou quem venceu ou que o jogo terminaria empatado."
        />
        <ScoringRow
          points="0"
          title="Resultado errado"
          description="O jogo terminou diferente do seu palpite. Nunca há desconto."
        />
      </ul>
      <p className={styles.shotsNote}>
        Esses são os valores padrão. O admin do grupo pode ajustar quanto vale cada acerto na
        criação do bolão.
      </p>
    </section>
  )
}

function ScoringRow({
  points,
  title,
  description,
}: {
  points: string
  title: string
  description: string
}) {
  return (
    <li className={styles.scoringRow}>
      <span className={styles.scoringPoints}>{points}</span>
      <div>
        <h3 className={styles.scoringTitle}>{title}</h3>
        <p className={styles.rowText}>{description}</p>
      </div>
    </li>
  )
}

function Faq() {
  return (
    <section id="faq" className={styles.section} aria-labelledby="faq-titulo">
      <h2 id="faq-titulo" className={styles.sectionTitle}>
        Perguntas frequentes
      </h2>
      <div className={styles.block}>
        <FaqItem
          q="O Palpitae é gratuito?"
          a="Sim. Você entra com sua conta Google e cria bolões sem pagar nada."
        />
        <FaqItem
          q="Como funciona a pontuação?"
          a="Você ganha 3 pontos por acertar o placar exato e 1 ponto por acertar apenas o resultado (vitória, empate ou derrota)."
        />
        <FaqItem
          q="Como entro em um grupo?"
          a={
            'Peça o código ou o link de convite ao admin do grupo e use a opção "Entrar com código".'
          }
        />
        <FaqItem
          q="Preciso instalar algum aplicativo?"
          a="Não. O Palpitae funciona direto no navegador, no celular ou no computador."
        />
        <FaqItem
          q="O Palpitae é site de apostas?"
          a="Não. O Palpitae é um bolão de palpites entre amigos e não envolve dinheiro. Ninguém deposita, aposta ou recebe prêmio pelo app."
        />
        <FaqItem
          q="Quais campeonatos tem no Palpitae?"
          a={catalogFaqAnswer()}
        />
        <FaqItem
          q="Posso entrar no meio da temporada?"
          a="Sim. Quem entra com o campeonato em andamento começa com 0 pontos no que já passou e disputa a partir das rodadas ainda abertas. A pontuação inicial é real: não há ajuste manual nem importação de placares antigos."
        />
        <FaqItem
          q="Dá para importar uma planilha de bolão?"
          a="Não. O Palpitae não importa planilha. Cada participante registra os próprios palpites depois de entrar. O que existe é a importação de palpites entre grupos do próprio Palpitae, quando você já joga o mesmo campeonato em outro grupo."
        />
      </div>
    </section>
  )
}

function Guides() {
  return (
    <section id="guias" className={styles.section} aria-labelledby="guias-titulo">
      <h2 id="guias-titulo" className={styles.sectionTitle}>
        Guias para montar seu bolão
      </h2>
      <ul className={styles.block}>
        {LANDING_GUIDE_LINKS.map((g) => (
          <li key={g.slug} className={styles.guideRow}>
            <a
              href={`/guias/${g.slug}/`}
              className={styles.guideLink}
              onClick={() => trackEvent('click_landing_guia', { guia: g.slug })}
            >
              {g.label}
            </a>
            <p className={styles.rowText}>{g.description}</p>
          </li>
        ))}
      </ul>
      <a
        href="/guias/"
        className={styles.guidesAll}
        onClick={() => trackEvent('click_landing_guias')}
      >
        Ver todos os guias de bolão
      </a>
    </section>
  )
}

function Cta() {
  return (
    <section className={`${styles.section} ${styles.cta}`}>
      <h2 className={styles.sectionTitle}>Pronto para palpitar?</h2>
      <p className={styles.sectionLead}>
        Entre com sua conta Google e crie seu primeiro bolão agora.
      </p>
      <div className={styles.googleAction}>
        <GoogleLoginButton />
      </div>
    </section>
  )
}

function Footer() {
  return (
    <footer className={styles.footer}>
      <span className={styles.footerNote}>Palpitae — Bolões de futebol com seus amigos</span>
      <a
        href="/guias/"
        className={styles.footerLink}
        onClick={() => trackEvent('click_footer_guias')}
      >
        Guias de bolão
      </a>
      <a href="/privacidade" className={styles.footerLink}>
        Política de privacidade
      </a>
      <a
        href="https://pedrosatin.com"
        target="_blank"
        rel="noreferrer"
        className={styles.footerLink}
        onClick={() => trackEvent('click_footer_autor')}
      >
        Feito por Pedro Satin
      </a>
      <span className={styles.footerNote}>
        Contato:{' '}
        <a href={`mailto:${CONTACT_EMAIL}`} className={styles.footerLink}>
          {CONTACT_EMAIL}
        </a>
      </span>
    </footer>
  )
}

function FaqItem({ q, a }: { q: string; a: string }) {
  return (
    <details className={styles.faqItem}>
      <summary className={styles.faqQuestion}>{q}</summary>
      <p className={styles.faqAnswer}>{a}</p>
    </details>
  )
}

function Shot({
  src,
  alt,
  width,
  height,
  loading,
  fetchPriority,
}: {
  src: string
  alt: string
  width: number
  height: number
  loading: 'eager' | 'lazy'
  fetchPriority?: 'high' | 'low' | 'auto'
}) {
  return (
    <picture className={styles.shot}>
      <source srcSet={src.replace(/\.png$/, '.webp')} type="image/webp" />
      <img
        src={src}
        alt={alt}
        width={width}
        height={height}
        loading={loading}
        fetchPriority={fetchPriority}
      />
    </picture>
  )
}
