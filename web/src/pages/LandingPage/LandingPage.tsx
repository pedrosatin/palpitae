import { Link } from 'react-router-dom'
import GoogleLoginButton from '../../components/GoogleLoginButton'
import { trackEvent } from '../../analytics/ga'
import { CONTACT_EMAIL } from '../../lib/contact'
import styles from './LandingPage.module.css'
import { LANDING_GUIDE_LINKS } from './guideLinks'
import { catalogEyebrow, catalogFaqAnswer, groupCatalog } from './competitionCatalog'

/**
 * Public landing page — the marketing/preview face of Palpitae shown to
 * unauthenticated visitors who want to know what to expect before logging in.
 *
 * It showcases groups, round predictions and ranking with light screenshots
 * before Google OAuth, and funnels visitors to login. No authenticated data is
 * fetched here.
 *
 * Screenshots live in /public/screenshots/ and are served statically.
 */
export default function LandingPage() {
  return (
    <div className={styles.root}>
      <Header />
      <main>
        <Hero />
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

function Header() {
  return (
    <header className={styles.nav}>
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
        <Link to="/entrar" className={styles.navCta} onClick={() => trackEvent('click_nav_entrar')}>
          Entrar
        </Link>
      </nav>
    </header>
  )
}

function Hero() {
  return (
    <section className={styles.hero}>
      <div className={styles.heroCopy}>
        <span className={styles.eyebrow}>{catalogEyebrow()}</span>
        <h1 className={styles.heroTitle}>
          Bolões de futebol <span className={styles.accent}>com seus amigos</span>
        </h1>
        <p className={styles.heroSubtitle}>
          Grátis, sem apostas, entre amigos. Crie grupos privados, dê seus palpites rodada a rodada
          e dispute o topo da classificação.
        </p>
        <div className={styles.heroActions}>
          <GoogleLoginButton />
          <a
            href="#recursos"
            className={styles.secondaryAction}
            onClick={() => trackEvent('click_hero_ver_como_funciona')}
          >
            Ver como funciona ↓
          </a>
        </div>
      </div>

      <BrowserFrame className={styles.heroShot}>
        <Shot
          src="/screenshots/grupos.png"
          alt="Tela de grupos do Palpitae mostrando os bolões do usuário"
          width={1100}
          height={590}
          loading="eager"
          fetchPriority="high"
        />
      </BrowserFrame>
    </section>
  )
}

function Features() {
  return (
    <section id="recursos" className={styles.features}>
      <FeatureRow
        tag="Grupos"
        title="Crie ou entre em grupos privados"
        description="Monte um bolão com a galera em segundos. Compartilhe um código ou link de convite e acompanhe membros, sua posição e seus pontos de cada grupo. Dá para entrar no meio da temporada: você começa com 0 pontos no que já passou e disputa só as rodadas ainda abertas."
        shot="/screenshots/grupos.png"
        shotAlt="Lista de grupos com membros, posição e pontos"
        shotWidth={1100}
        shotHeight={590}
      />
      <FeatureRow
        reversed
        tag="Palpites"
        title="Dê seus palpites rodada a rodada"
        description="Cravou o placar? Ajuste os números de cada jogo e salve a rodada num toque, com o botão no fim da tela. Navegue entre as rodadas e palpite com antecedência. Não há importação de planilha: cada pessoa registra os próprios palpites. Se você já joga em outro grupo do Palpitae no mesmo campeonato, dá para importar esses palpites entre grupos."
        shot="/screenshots/palpites.png"
        shotAlt="Tela de palpites de uma rodada, com um card por jogo, os escudos dos times e botões de mais e menos para ajustar o placar de cada um"
        shotWidth={1100}
        shotHeight={712}
        srcSet={PALPITES_SRCSET}
        sizes={PALPITES_SIZES}
      />
      <FeatureRow
        tag="Ranking"
        title="Veja a classificação do grupo ao vivo"
        description="Posição, pontos da rodada e total ficam legíveis no celular, sem precisar entrar com Google para entender o formato. A prévia abaixo usa nomes brasileiros fictícios."
        shot="/screenshots/ranking.png"
        shotAlt="Ranking do bolão com Ana, Bruno, Carla e Diego, mostrando posição, pontos da rodada e total"
        shotWidth={1100}
        shotHeight={640}
        sources={RANKING_SOURCES}
      />
    </section>
  )
}

function Competitions() {
  return (
    <section id="campeonatos" className={styles.competitions} aria-labelledby="campeonatos-titulo">
      <h2 id="campeonatos-titulo" className={styles.sectionTitle}>
        Escolha o campeonato do seu bolão
      </h2>
      <p className={styles.sectionLead}>
        Cada grupo acompanha um campeonato. Estes estão abertos para criar bolão.
      </p>
      <div className={styles.competitionGroups}>
        {groupCatalog().map((group) => (
          <div key={group.region} className={styles.competitionGroup}>
            <h3 className={styles.competitionRegion}>{group.label}</h3>
            <ul className={styles.competitionList}>
              {group.names.map((name) => (
                <li key={name} className={styles.competitionItem}>
                  {name}
                </li>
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
    <section id="pontuacao" className={styles.scoring}>
      <h2 className={styles.sectionTitle}>Cravou o placar, leva mais</h2>
      <p className={styles.sectionLead}>
        Cada jogo vale pontos conforme o quanto você chegou perto do resultado real.
      </p>
      <ul className={styles.scoringGrid}>
        <ScoringCard
          points="3"
          title="Placar exato"
          description="Você acertou os gols dos dois times, como em um 2 a 1 cravado."
        />
        <ScoringCard
          points="1"
          title="Resultado certo"
          description="Errou o placar, mas acertou quem venceu — ou que o jogo terminaria empatado."
        />
        <ScoringCard
          points="0"
          title="Resultado errado"
          description="O jogo terminou diferente do que você palpitou. Sem desconto: nunca fica negativo."
        />
      </ul>
      <p className={styles.scoringNote}>
        Esses são os valores padrão. O admin do grupo pode ajustar quanto vale cada acerto na
        criação do bolão.
      </p>
    </section>
  )
}

function ScoringCard({
  points,
  title,
  description,
}: {
  points: string
  title: string
  description: string
}) {
  return (
    <li className={styles.scoringCard}>
      <span className={styles.scoringPoints}>{points}</span>
      <h3 className={styles.scoringTitle}>{title}</h3>
      <p className={styles.scoringDesc}>{description}</p>
    </li>
  )
}

function Faq() {
  return (
    <section id="faq" className={styles.faq}>
      <h2 className={styles.sectionTitle}>Perguntas frequentes</h2>
      <dl className={styles.faqList}>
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
            'Peça o código ou o link de convite ao admin do grupo e use a opção "Entrar em grupo".'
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
      </dl>
    </section>
  )
}

function Guides() {
  return (
    <section id="guias" className={styles.guides} aria-labelledby="guias-titulo">
      <h2 id="guias-titulo" className={styles.sectionTitle}>
        Guias para montar seu bolão
      </h2>
      <ul className={styles.guideList}>
        {LANDING_GUIDE_LINKS.map((g) => (
          <li key={g.slug} className={styles.guideItem}>
            <a
              href={`/guias/${g.slug}/`}
              className={styles.guideLink}
              onClick={() => trackEvent('click_landing_guia', { guia: g.slug })}
            >
              {g.label}
            </a>
            <p className={styles.guideDesc}>{g.description}</p>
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
    <section className={styles.cta}>
      <h2 className={styles.ctaTitle}>Pronto para palpitar?</h2>
      <p className={styles.ctaSubtitle}>
        Entre com sua conta Google e crie seu primeiro bolão agora.
      </p>
      <div className={styles.ctaButton}>
        <GoogleLoginButton />
      </div>
    </section>
  )
}

function Footer() {
  return (
    <footer className={styles.footer}>
      <img
        src="/logo-text.svg"
        alt="Palpitae"
        width={86}
        height={22}
        className={styles.footerLogo}
      />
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

const PALPITES_SRCSET = '/screenshots/palpites-640.webp 640w, /screenshots/palpites.webp 1100w'
const PALPITES_SIZES = '(max-width: 860px) calc(100vw - 3rem), 456px'

const RANKING_SOURCES: ShotSource[] = [
  {
    srcSet: '/screenshots/ranking-390.svg',
    type: 'image/svg+xml',
    media: '(max-width: 860px)',
    width: 390,
    height: 640,
  },
  {
    srcSet: '/screenshots/ranking.webp',
    type: 'image/webp',
    media: '(min-width: 861px)',
    width: 1100,
    height: 640,
  },
]

function FeatureRow({
  tag,
  title,
  description,
  shot,
  shotAlt,
  shotWidth,
  shotHeight,
  reversed = false,
  srcSet,
  sizes,
  sources,
}: {
  tag: string
  title: string
  description: string
  shot: string
  shotAlt: string
  shotWidth: number
  shotHeight: number
  reversed?: boolean
  srcSet?: string
  sizes?: string
  sources?: ShotSource[]
}) {
  return (
    <article className={`${styles.feature} ${reversed ? styles.featureReversed : ''}`}>
      <div className={styles.featureCopy}>
        <span className={styles.featureTag}>{tag}</span>
        <h2 className={styles.featureTitle}>{title}</h2>
        <p className={styles.featureDesc}>{description}</p>
      </div>
      <BrowserFrame className={styles.featureShot}>
        <Shot
          src={shot}
          alt={shotAlt}
          width={shotWidth}
          height={shotHeight}
          loading="lazy"
          srcSet={srcSet}
          sizes={sizes}
          sources={sources}
        />
      </BrowserFrame>
    </article>
  )
}

function FaqItem({ q, a }: { q: string; a: string }) {
  return (
    <div className={styles.faqItem}>
      <dt className={styles.faqQuestion}>{q}</dt>
      <dd className={styles.faqAnswer}>{a}</dd>
    </div>
  )
}

type ShotSource = {
  srcSet: string
  type?: string
  media?: string
  sizes?: string
  width?: number
  height?: number
}

/**
 * Product screenshot that prefers a WebP source (30-65% smaller) and falls
 * back to the original PNG on browsers without WebP support. The WebP path is
 * derived from the PNG path by extension, so both files share one source of
 * truth. The hero shot passes loading="eager" and fetchPriority="high" (it's
 * the LCP element, and the preload in index.html carries the same priority);
 * the rest lazy-load.
 *
 * A captura de palpites da seção de recursos usa srcSet/sizes para entregar
 * uma variante de 640w no celular, onde ela ocupa a largura da tela menos o
 * padding; width/height ficam no <img> para o CLS não mudar. Ela fica abaixo
 * da dobra, então carrega lazy: só a captura do hero disputa prioridade na
 * abertura.
 *
 * @param sources Optional `<source>` list (media + type) for responsive previews
 *   such as the ranking SVG at 390 px.
 */
function Shot({
  src,
  alt,
  width,
  height,
  loading,
  fetchPriority,
  srcSet,
  sizes,
  sources,
}: {
  src: string
  alt: string
  width: number
  height: number
  loading: 'eager' | 'lazy'
  fetchPriority?: 'high' | 'low' | 'auto'
  srcSet?: string
  sizes?: string
  sources?: ShotSource[]
}) {
  const webp = src.replace(/\.png$/, '.webp')
  return (
    <picture>
      {sources
        ? sources.map((source) => (
            <source
              key={`${source.media ?? ''}:${source.srcSet}`}
              srcSet={source.srcSet}
              type={source.type}
              media={source.media}
              sizes={source.sizes}
              width={source.width}
              height={source.height}
            />
          ))
        : (
            <source srcSet={srcSet ?? webp} type="image/webp" sizes={srcSet ? sizes : undefined} />
          )}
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

function BrowserFrame({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={`${styles.frame} ${className ?? ''}`}>
      <div className={styles.frameBar}>
        <span className={styles.frameDot} />
        <span className={styles.frameDot} />
        <span className={styles.frameDot} />
      </div>
      <div className={styles.frameBody}>{children}</div>
    </div>
  )
}
