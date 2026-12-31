/**
 * Build-time generation of the public SEO "guides" pages.
 *
 * These are evergreen, top-of-funnel content pages (e.g. "what is a football
 * pool") rendered to PLAIN STATIC HTML at build time — no React, no client JS,
 * no auth gate. Crawlers don't execute JS (see context-seo.md / ADR-006), so
 * the only way a content page reliably indexes is as a real .html file. Each
 * guide is emitted at /guias/<slug>/index.html, plus an index at /guias/, and
 * every URL is added to sitemap.xml and to /llms.txt. A página de privacidade
 * (texto em build/privacy.ts) sai do mesmo jeito, em /privacidade.
 *
 * On Cloudflare Pages static assets are served before the SPA fallback in
 * _redirects (`/* /index.html 200`), so these files win over the React app.
 */
import { execSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Connect, Plugin } from 'vite'
import { analyticsHead, consentBanner, CONSENT_CSS, normalizeGaId } from './analytics.ts'
import { PRIVACY_PATH, privacyPolicy } from './privacy.ts'
import { CONTACT_EMAIL } from '../src/lib/contact.ts'
import { catalogFaqAnswer, groupCatalog } from '../src/pages/LandingPage/competitionCatalog.ts'
import { THEME_BOOTSTRAP_SCRIPT, THEME_COLOR } from '../src/lib/theme.ts'

const SITE_URL = 'https://palpitae.com.br'
const SITE_IMAGE_ALT = 'Palpitae | Bolão de futebol online grátis com os amigos'
const OG_IMAGE_URL = `${SITE_URL}/og-home-2026-12.png`
export const guideOgImagePath = (slug: string) => `/og/guias/${slug}-2026-12.png`
const LOGIN_PATH = '/entrar'

function loginHref(from: string, competitionSlug?: string): string {
  const params = new URLSearchParams({ from })
  if (competitionSlug) params.set('competicao', competitionSlug)
  return `${LOGIN_PATH}?${params}`
}

interface GuideFigure {
  src: string
  webp?: string
  alt: string
  caption?: string
  width: number
  height: number
}

interface GuideInlineLink {
  text: string
  href: string
}

interface GuideTable {
  caption: string
  headers: string[]
  rows: string[][]
}

interface GuideSection {
  heading: string
  body: string[]
  inlineLinks?: GuideInlineLink[]
  items?: string[]
  table?: GuideTable
  figure?: GuideFigure
  link?: { href: string; label: string }
}

interface GuideFaq {
  question: string
  answer: string
}

interface GuideCtaButton {
  label: string
  competitionSlug?: string
}

interface GuideCta {
  heading: string
  text: string
  label: string
  buttons?: GuideCtaButton[]
}

const DEFAULT_CTA: GuideCta = {
  heading: 'Pronto para começar?',
  text: 'Crie um bolão grátis e convide seus amigos em segundos.',
  label: 'Criar meu bolão grátis',
}

interface Guide {
  slug: string
  title: string
  h1?: string
  teaser: string
  description: string
  intro: string
  sections: GuideSection[]
  faq?: GuideFaq[]
  related?: string[]
  cta?: GuideCta
  competitionSlug?: string
  published: string
  updated: string
}

/**
 * The evergreen guide catalog. Topics are intentionally timeless so they keep
 * ranking across seasons and tournaments: a specific edition (e.g. "Copa do
 * Mundo 2026") only appears in the past tense, never as the current season. Add new guides
 * here and they flow into the HTML output and the sitemap automatically.
 */
export const guides: Guide[] = [
  {
    slug: 'o-que-e-bolao-de-futebol',
    title: 'O que é bolão de futebol e como funciona',
    teaser:
      'O que é um bolão, como funciona a pontuação e por que disputar palpites com os amigos deixa qualquer campeonato muito mais divertido.',
    description:
      'Bolão de futebol é uma disputa de palpites: cada um tenta acertar o placar dos jogos e soma pontos. Veja como funciona, as regras e como montar o seu.',
    intro:
      'Bolão de futebol é uma das formas mais divertidas de acompanhar um campeonato com os amigos. Em vez de só torcer, todo mundo arrisca os placares das partidas e disputa ponto a ponto quem entende mais de futebol. Veja o que é, como funciona a pontuação e como montar o seu.',
    sections: [
      {
        heading: 'O que é um bolão de futebol',
        body: [
          'Um bolão é uma competição paralela ao campeonato real. Antes de cada jogo, os participantes registram seus palpites, normalmente o placar exato ou apenas o resultado (vitória, empate ou derrota). Conforme as partidas acontecem, cada acerto vale pontos, e quem somar mais pontos ao fim do torneio vence o bolão.',
          'Dá para fazer bolão de praticamente qualquer competição: Copa do Mundo, Brasileirão, Libertadores, Champions League ou o campeonato estadual. A lógica é sempre a mesma, muda só o calendário de jogos.',
        ],
      },
      {
        heading: 'Como funciona a pontuação',
        body: [
          'As regras variam de grupo para grupo, mas o padrão mais comum dá mais pontos para o palpite de placar exato e menos pontos para quem acerta só o vencedor. Uma distribuição típica é 3 pontos por cravar o placar e 1 ponto por acertar apenas o resultado.',
          'Em torneios de mata-mata, alguns grupos dão mais pontos nas fases finais, já que os jogos ficam mais difíceis e decisivos. Vale combinar isso com o grupo antes de começar.',
        ],
      },
      {
        heading: 'Bolão online ou no papel?',
        body: [
          'Por muito tempo os bolões eram feitos em planilhas ou cadernos, com alguém somando os pontos na mão. Funciona, mas dá trabalho: é fácil errar a conta, perder um palpite e gerar discussão sobre quem pontuou o quê.',
          'Um bolão online grátis resolve isso. Os palpites ficam registrados, a pontuação é calculada automaticamente a cada resultado e a classificação atualiza sozinha. Todo mundo acompanha pelo celular, sem planilha e sem dor de cabeça.',
        ],
        inlineLinks: [{ text: 'bolão online grátis', href: '/guias/bolao-online-gratis/' }],
      },
      {
        heading: 'Como começar o seu bolão',
        body: [
          'Para montar um bolão você precisa de três coisas: um grupo de amigos, um campeonato para acompanhar e um jeito de registrar os palpites e somar os pontos.',
          'No Palpitae é gratuito. Você cria um grupo privado, convida a galera por um link e cada um dá seus palpites rodada a rodada. A pontuação e a classificação são automáticas.',
        ],
      },
    ],
    related: [
      'como-organizar-um-bolao',
      'regras-e-pontuacao-de-bolao',
      'bolao-online-gratis',
      'bolao-do-brasileirao',
    ],
    published: '2026-06-20',
    updated: '2026-06-20',
  },
  {
    slug: 'como-organizar-um-bolao',
    title: 'Como organizar um bolão (passo a passo)',
    teaser:
      'Passo a passo para montar um bolão: escolher o campeonato, combinar as regras, chamar a galera e acompanhar a classificação sem dor de cabeça.',
    description:
      'Passo a passo para organizar um bolão com os amigos: escolher o campeonato, definir as regras de pontuação, convidar a galera e acompanhar a classificação.',
    intro:
      'Organizar um bolão é simples, mas alguns cuidados no começo evitam confusão lá na frente, principalmente na hora de definir regras e somar pontos. Veja um passo a passo para montar o seu bolão com os amigos.',
    sections: [
      {
        heading: 'Escolha o campeonato',
        body: [
          'O primeiro passo é decidir qual competição o bolão vai acompanhar: Copa do Mundo, Brasileirão, Libertadores, Champions ou o estadual. Campeonatos longos rendem uma disputa que dura a temporada inteira. Torneios curtos, como uma Copa, são ótimos para quem quer emoção concentrada em poucas semanas.',
          'Vale alinhar desde já se o bolão cobre todos os jogos ou só uma fase específica, como apenas o mata-mata de uma Copa.',
        ],
      },
      {
        heading: 'Defina as regras de pontuação',
        body: [
          'Combine antes como cada acerto vale. O modelo mais comum dá mais pontos pelo placar exato e menos por acertar só o resultado. Deixe claro também como ficam os casos especiais: prorrogação, pênaltis e jogos adiados.',
          'Regras simples e escritas evitam a discussão clássica de fim de campeonato sobre quem pontuou o quê. Se usar uma plataforma online, a pontuação já vem definida e calculada automaticamente.',
        ],
      },
      {
        heading: 'Convide os amigos',
        body: [
          'Um bolão fica bom com gente o suficiente para criar rivalidade. Chame os amigos por um grupo de WhatsApp, defina um prazo para todo mundo entrar e comece junto com a primeira rodada.',
          'No Palpitae você cria um grupo privado e convida a galera por um link ou código. Cada um entra com a conta Google e já começa a palpitar.',
        ],
      },
      {
        heading: 'Acompanhe a classificação',
        body: [
          'Durante o campeonato, a graça é acompanhar a tabela a cada rodada e provocar quem está atrás. Se a soma de pontos for manual, reserve um tempo após cada rodada para atualizar tudo.',
          'Com um bolão online isso é automático. A cada resultado a pontuação e a classificação se atualizam sozinhas, e todo mundo vê quem está na frente em tempo real.',
        ],
        inlineLinks: [{ text: 'bolão online', href: '/guias/bolao-online-gratis/' }],
      },
    ],
    faq: [
      {
        question: 'Como funciona um bolão entre amigos?',
        answer:
          'Antes de cada jogo, cada participante registra um palpite de placar. Quando a partida termina, quem cravou o placar ganha mais pontos e quem acertou só o vencedor ou o empate ganha menos (no modo Clássico do Palpitae, 3 e 1). A soma dos pontos forma o ranking do grupo, e quem estiver na frente no fim do campeonato vence.',
      },
      {
        question: 'Bolão entre amigos precisa envolver dinheiro?',
        answer:
          'Não. A disputa pode ser só de pontos e classificação. O Palpitae não recebe depósito nem Pix, não usa odds e não paga prêmio em dinheiro.',
      },
    ],
    related: [
      'o-que-e-bolao-de-futebol',
      'regras-e-pontuacao-de-bolao',
      'bolao-online-gratis',
      'bolao-de-empresa',
    ],
    published: '2026-06-20',
    updated: '2026-12-17',
  },
  {
    slug: 'regras-e-pontuacao-de-bolao',
    title: 'Regras de bolão: sistemas de pontuação comuns',
    teaser:
      'Os sistemas de pontuação mais usados nos bolões, do placar exato aos casos de pênaltis, e como escolher as regras ideais para o seu grupo.',
    description:
      'Quantos pontos vale o placar exato? Veja as regras de bolão de futebol mais usadas, com exemplos de pontuação, e escolha a do seu grupo.',
    intro:
      'Não existe uma regra oficial de bolão, cada grupo define a sua. Mas alguns sistemas de pontuação são clássicos porque equilibram sorte e conhecimento. Veja os mais usados para escolher o do seu grupo.',
    sections: [
      {
        heading: 'Placar exato ou acerto do resultado',
        body: [
          'O sistema mais comum separa dois tipos de acerto. Cravar o placar exato (por exemplo, 2 a 1) vale mais pontos, e acertar só o resultado, quem venceu ou empate, vale menos.',
          'Esse modelo premia quem arrisca um placar certeiro, mas ainda dá chance a quem só sentiu o vencedor. Uma distribuição típica é 3 pontos para o placar exato e 1 ponto para o resultado (o Palpitae é assim).',
        ],
      },
      {
        heading: 'Quantos pontos vale cada palpite no Palpitae?',
        body: [
          'No modo Clássico, cada palpite vale 3 pontos pelo placar exato, 1 pelo acerto do resultado (vitória ou empate) com placar diferente, ou 0 se errar o resultado. Em partidas elegíveis, acertar o vencedor nos pênaltis soma 1 ponto ao palpite de empate.',
        ],
        items: [
          'Placar exato. O jogo terminou 2 a 1 e você palpitou 2 a 1. Você ganha 3 pontos.',
          'Vencedor certo. O jogo terminou 2 a 1 e você palpitou 1 a 0. Você ganha 1 ponto porque acertou a vitória do mandante.',
          'Empate certo. O jogo terminou 1 a 1 e você palpitou 0 a 0. Você ganha 1 ponto porque acertou o empate.',
          'Resultado errado. O jogo terminou 2 a 1 e você palpitou 1 a 2. Você ganha 0 pontos.',
          'Placar exato com bônus. Em uma final de jogo único, o placar foi 1 a 1 após a prorrogação e o mandante venceu nos pênaltis. Se você palpitou 1 a 1 e vitória do mandante nos pênaltis, ganha 4 pontos (3 pelo placar e 1 pelo bônus).',
          'Empate com bônus. Nessa mesma final, se você palpitou 0 a 0 e vitória do mandante nos pênaltis, ganha 2 pontos (1 pelo empate e 1 pelo bônus).',
        ],
      },
      {
        heading: 'Pontos por fase no mata-mata',
        body: [
          'Em torneios de mata-mata, alguns grupos dão mais pontos conforme as fases avançam, já que os jogos ficam mais difíceis e decisivos. Assim, acertar a final pode valer mais do que acertar um jogo da primeira fase.',
          'É um ajuste opcional. Se o seu grupo prefere algo mais simples, manter a mesma pontuação em todas as fases funciona bem e é mais fácil de acompanhar.',
        ],
      },
      {
        heading: 'Casos especiais: prorrogação e pênaltis',
        body: [
          'Defina antes se o palpite vale pelo placar dos 90 minutos ou pelo placar ao fim da prorrogação.',
          'No Palpitae vale o placar do tempo normal somado à prorrogação, sem os gols da disputa de pênaltis. Um jogo que termina 1 a 1 depois dos 120 minutos e vai para os pênaltis conta como empate de 1 a 1 para o palpite.',
          'Nas fases de jogo único que o campeonato decide nos pênaltis, quem palpitou empate também escolhe quem vence a disputa. Acertar o vencedor dá um bônus de 1 ponto por padrão, e quem cria o grupo pode ajustar esse valor de 0 a 10. Errar o vencedor dos pênaltis não tira pontos do palpite.',
          'Combinar isso no início evita discussão quando um jogo for decidido nos pênaltis.',
        ],
      },
      {
        heading: 'Escolha as regras do seu grupo',
        body: [
          'Não há certo ou errado. O melhor sistema é o que o seu grupo achar mais divertido. Grupos competitivos costumam valorizar o placar exato, enquanto grupos casuais preferem regras simples, só de resultado.',
          'Se quiser pular essa parte, uma plataforma de bolão já vem com um sistema de pontuação pronto e calcula tudo automaticamente. É só palpitar.',
        ],
      },
    ],
    related: [
      'como-organizar-um-bolao',
      'o-que-e-bolao-de-futebol',
      'dicas-para-acertar-palpites',
      'bolao-do-brasileirao',
    ],
    published: '2026-06-20',
    updated: '2026-12-15',
  },
  {
    slug: 'bolao-do-brasileirao',
    title: 'Bolão do Brasileirão 2027 grátis entre amigos',
    teaser:
      'Como criar um bolão do Brasileirão 2027 grátis: passo a passo com pontuação, convite no WhatsApp e tabela junto do ranking.',
    description:
      'Crie já seu bolão do Brasileirão 2027 grátis no Palpitae. Veja os jogos da 1ª rodada, a pontuação e o convite pelo WhatsApp. Sem dinheiro.',
    intro:
      'Já dá para criar o bolão do Brasileirão Série A 2027 no Palpitae. É grátis, sem depósito, Pix, odds ou prêmio em dinheiro, e a disputa é só de pontos entre amigos. Entre com a conta Google, crie o grupo, defina a pontuação e chame a turma pelo WhatsApp.',
    cta: {
      heading: 'Entre e crie o grupo do bolão',
      text: 'Depois de entrar com a conta Google, o formulário abre com a Série A 2027 escolhida.',
      label: 'Criar bolão no Palpitae',
    },
    competitionSlug: 'campeonato-brasileiro-serie-a-2027',
    sections: [
      {
        heading: 'Como criar o bolão do Brasileirão no Palpitae',
        body: [
          'Você entra com a conta Google, abre Criar grupo, dá um nome ao bolão e escolhe a Série A 2027. As regras já vêm preenchidas no modo Clássico. Para mudar a pontuação ou a visibilidade dos palpites, abra Regras do grupo antes de criar.',
          'Cada participante entra pelo convite, palpita até o apito inicial de cada jogo e acompanha o ranking do grupo ao lado da tabela do campeonato.',
        ],
        figure: {
          src: '/screenshots/guias/criar-grupo-pontuacao.png',
          webp: '/screenshots/guias/criar-grupo-pontuacao.webp',
          alt: 'Formulário Criar grupo do Palpitae com Brasileirão Série A 2027 em pré-temporada e as Regras do grupo abertas: modos Clássico, Só placar exato, Só vencedor e Personalizado, visibilidade dos palpites e jogo em dobro',
          caption:
            'Em Regras do grupo você escolhe a pontuação, a visibilidade dos palpites e o jogo em dobro.',
          width: 328,
          height: 1034,
        },
      },
      {
        heading: 'Chamar a galera no WhatsApp',
        body: [
          'Depois que o grupo existe, a tela de sucesso destaca o botão Chamar a galera no WhatsApp. No celular ele abre o compartilhamento nativo; no computador abre o WhatsApp com a mensagem e o link do convite. Também dá para copiar o link ou o código do convite.',
        ],
        figure: {
          src: '/screenshots/guias/whatsapp-convite.png',
          webp: '/screenshots/guias/whatsapp-convite.webp',
          alt: 'Tela Grupo criado com o botão Chamar a galera no WhatsApp, código de convite e link para copiar',
          caption:
            'O botão Chamar a galera no WhatsApp é a ação principal para trazer os amigos ao bolão.',
          width: 328,
          height: 630,
        },
      },
      {
        heading: 'Pontuação recomendada para 38 rodadas',
        body: [
          'Em Regras do grupo há quatro modos. Clássico: 3 pontos no placar exato e 1 no resultado. Só placar exato: 3 e 0. Só vencedor: 0 e 1, com palpite em Casa, Empate ou Fora. Personalizado: valores livres de 0 a 10. Para 38 rodadas, o Clássico já vem marcado no formulário.',
          'Na mesma tela você escolhe a visibilidade: Oculto até o jogo começar, para ninguém copiar o placar do amigo, ou Sempre visível. Cada palpite trava no horário de início do próprio jogo, o que importa no Brasileirão porque a rodada se espalha entre sexta e segunda.',
          'A página do grupo junta o ranking do bolão e a tabela do Brasileirão, e os dois se atualizam sozinhos. Em 380 jogos, isso elimina a conta manual de pontos e de classificação.',
        ],
        figure: {
          src: '/screenshots/ranking.png',
          webp: '/screenshots/ranking.webp',
          alt: 'Página do grupo no Palpitae com o ranking do bolão e as abas Palpitar, Ranking, Grupo e Tabela',
          caption:
            'No grupo, o ranking do bolão e a tabela do Brasileirão ficam nas abas Ranking e Tabela.',
          width: 360,
          height: 450,
        },
      },
      {
        heading: 'O grupo do Brasileirão 2027 antes da estreia',
        body: [
          `A Série A 2027 já está na criação de grupo. Em pré-temporada, o grupo fica pronto para receber os participantes, e os jogos entram nele quando forem carregados. ${catalogFaqAnswer()}`,
        ],
      },
      {
        heading: 'Jogos da 1ª rodada do Brasileirão 2027',
        body: [
          'A tabela básica da CBF marca a 1ª rodada para 27 e 28 de janeiro de 2027, quarta e quinta-feira. A notícia da CBF ainda não informa o horário nem o dia exato de cada jogo.',
        ],
        items: [
          'Fluminense x Mirassol',
          'Vasco x Corinthians',
          'Palmeiras x Fortaleza',
          'São Paulo x Bahia',
          'Novorizontino x Coritiba',
          'Atlético-MG x Juventude',
          'Grêmio x Red Bull Bragantino',
          'Athletico-PR x Santos',
          'Vitória x Cruzeiro',
          'Vila Nova x Flamengo',
        ],
        link: {
          href: 'https://www.cbf.com.br/futebol-brasileiro/noticias/campeonato-brasileiro-serie-a/a/cbf-divulga-tabela-do-campeonato-brasileiro-serie-a-2027',
          label: 'Ver a tabela divulgada pela CBF',
        },
      },
      {
        heading: 'Por que o Brasileirão dá um ótimo bolão',
        body: [
          'Uma Copa do Mundo dura um mês. O Brasileirão é um campeonato de pontos corridos com 20 times e 380 jogos, e o bolão acompanha a temporada inteira. Quem começa mal tem tempo de sobra para se recuperar.',
          'Pontos corridos também premiam consistência. Acertar o resultado de jogos "fáceis" toda rodada soma tanto quanto cravar um placar improvável de vez em quando, e quem acompanha o campeonato de verdade leva vantagem.',
        ],
      },
      {
        heading: 'Como manter o grupo engajado por 38 rodadas',
        body: [
          'A temporada é longa, e o grupo esvazia se registrar o palpite der trabalho. Palpite pelo celular, lembrete antes da rodada e classificação atualizada automaticamente fazem mais diferença do que qualquer troféu ou brincadeira do grupo.',
          'Marcos no caminho também ajudam, como quem lidera no primeiro turno, quem foi o melhor do returno e quem acertou mais placares exatos. Esses títulos paralelos renovam o interesse de quem já não briga pelo topo.',
        ],
      },
    ],
    faq: [
      {
        question: 'O bolão do Brasileirão no Palpitae envolve dinheiro ou é casa de apostas?',
        answer:
          'O Palpitae em palpitae.com.br oferece bolão gratuito entre amigos, só com pontos e classificação. O site não recebe depósito nem Pix, não usa odds e não paga prêmio em dinheiro. Também não é casa de apostas nem site .bet, e não tem relação com palpitae.bet.',
      },
      {
        question: 'Quando começa o Brasileirão 2027?',
        answer:
          'A 1ª rodada está marcada para 27 e 28 de janeiro de 2027, e a última para 1º de dezembro, segundo a tabela básica da CBF.',
      },
      {
        question: 'Já dá para criar o bolão do Brasileirão 2027?',
        answer:
          'Sim. Escolha a Série A 2027 ao criar o grupo. Ele fica em pré-temporada, e os jogos entram nele quando forem carregados.',
      },
      {
        question: 'Quantos jogos tem o Brasileirão Série A?',
        answer:
          'São 380 jogos. Os 20 times se enfrentam em turno e returno, num total de 38 rodadas.',
      },
      {
        question: 'Dá para começar um bolão do Brasileirão com o campeonato em andamento?',
        answer:
          'Sim. Você pode criar ou entrar num grupo a qualquer momento e palpitar nos jogos que ainda não começaram. Contam pontos os jogos em que você deu palpite.',
      },
      {
        question: 'O que acontece com jogo adiado no bolão?',
        answer:
          'No Palpitae, jogo adiado não trava o palpite. Ele continua aberto para edição até a nova data e só pontua quando a partida acontece.',
      },
    ],
    related: [
      'leve-sua-liga',
      'regras-e-pontuacao-de-bolao',
      'bolao-online-gratis',
      'dicas-para-acertar-palpites',
    ],
    published: '2026-07-12',
    updated: '2026-12-24',
  },
  {
    slug: 'leve-sua-liga',
    title: 'Leve sua liga de amigos para o Palpitaê',
    teaser:
      'A temporada 2026 é a última do Cartola. Monte a liga de amigos no Palpitaê: bolão de placar exato, grátis, com convite pelo WhatsApp.',
    description:
      'Monte um bolão de placar grátis com sua liga de amigos. Reserve já o grupo do Brasileirão 2027 ou jogue agora a Premier League ou a Champions.',
    intro:
      'Se você organizava a liga de amigos, de trabalho ou de família no Cartola, a temporada 2026 é a última. O Palpitaê é um bolão de placar exato entre amigos: cada um registra o placar dos jogos, ganha pontos e disputa o ranking do grupo. O app é gratuito, não movimenta dinheiro e não tem escalação de jogadores. Abaixo está o passo a passo para montar a liga e duas formas de começar.',
    cta: {
      heading: 'Escolha como começar a liga',
      text: 'Comece já na Premier League ou na Liga dos Campeões, ou reserve já o grupo do Brasileirão 2027, que está em pré-temporada. Depois do login com Google, o formulário abre com a competição escolhida.',
      label: 'Reservar Brasileirão 2027',
      buttons: [
        {
          label: 'Reservar Brasileirão 2027',
          competitionSlug: 'campeonato-brasileiro-serie-a-2027',
        },
        {
          label: 'Jogar a Premier League agora',
          competitionSlug: 'premier-league-2026',
        },
        {
          label: 'Jogar a Liga dos Campeões agora',
          competitionSlug: 'uefa-champions-league-2026',
        },
      ],
    },
    competitionSlug: 'campeonato-brasileiro-serie-a-2027',
    sections: [
      {
        heading: 'O que o Palpitaê faz',
        body: [
          'No Palpitaê cada participante palpita o placar dos jogos da competição escolhida. Acertar o placar exato vale mais pontos do que acertar só o resultado. A pontuação e o ranking do grupo atualizam sozinhos a cada partida.',
          'Não há mercado de atletas, scouts por jogador nem time escalado a cada rodada. A disputa é de placar entre as pessoas do grupo, no celular ou no computador, com login pela conta Google.',
          'Criar o grupo, convidar e acompanhar a classificação é gratuito. O Palpitaê não recebe depósito nem Pix e não paga prêmio em dinheiro. Qualquer combinado de brinde fica fora do app, por conta do próprio grupo.',
        ],
      },
      {
        heading: 'O que o bolão da sua liga tinha e como fica aqui',
        body: [
          'Cada liga tem seus costumes. Estes são os mais comuns num bolão de placar entre amigos e o que o Palpitaê faz com cada um:',
        ],
        items: [
          'Conferir a parcial no meio da rodada: com jogo em andamento, o ranking mostra os pontos provisórios de cada pessoa.',
          'Destacar quem foi melhor em cada fase: nos pontos corridos, o ranking tem recorte por turno. Em qualquer competição, tem recorte por mês.',
          'Ter um jogo que vale mais: cada pessoa escolhe um jogo da rodada para valer o dobro dos pontos. Quem organiza pode desligar.',
          'Zoar no fim da rodada: o resumo mostra o rei da rodada, a lanterna e quem cravou placar, com uma imagem pronta para o WhatsApp.',
          'Impedir a cópia de palpite: por padrão, os palpites dos outros só aparecem quando o jogo começa.',
          'Somar os pontos na planilha: o app calcula sozinho quando o jogo termina.',
        ],
      },
      {
        heading: 'Três passos para montar a liga',
        body: [
          '1. Entre com a conta Google e abra Criar grupo. Dê um nome à liga e escolha a competição. As regras começam no modo Clássico, com 3 pontos no placar exato e 1 no resultado. Para mudar, abra Regras do grupo.',
          '2. Depois que o grupo existe, use o botão Chamar a galera no WhatsApp. No celular ele abre o compartilhamento nativo; no computador monta a mensagem com o link do convite. Também dá para copiar o link ou o código.',
          '3. Cada amigo entra pelo convite, registra os palpites até o apito inicial de cada jogo e acompanha o ranking do grupo. Em competição de pré-temporada, o grupo fica pronto e os jogos entram quando forem carregados.',
        ],
        figure: {
          src: '/screenshots/guias/criar-grupo-pontuacao.png',
          webp: '/screenshots/guias/criar-grupo-pontuacao.webp',
          alt: 'Formulário Criar grupo do Palpitae com a Série A 2027 em pré-temporada e as Regras do grupo abertas, com pontuação, visibilidade dos palpites e jogo em dobro',
          caption:
            'Em Regras do grupo você escolhe a pontuação, a visibilidade dos palpites e o jogo em dobro.',
          width: 328,
          height: 1034,
        },
      },
      {
        heading: 'Convite pelo WhatsApp',
        body: [
          'O organizador traz a liga de uma vez. Depois de criar o grupo, a tela de sucesso destaca o botão Chamar a galera no WhatsApp. Cole o link no mesmo grupo em que a liga já conversava e peça para cada pessoa entrar com a conta Google.',
          'Cada grupo aceita até 50 participantes. Em ligas maiores, dá para criar um grupo por turma ou por área e comparar os líderes depois.',
        ],
        figure: {
          src: '/screenshots/guias/whatsapp-convite.png',
          webp: '/screenshots/guias/whatsapp-convite.webp',
          alt: 'Tela Grupo criado com o botão Chamar a galera no WhatsApp, código de convite e link para copiar',
          caption: 'O botão Chamar a galera no WhatsApp é a ação principal para trazer os amigos.',
          width: 328,
          height: 630,
        },
      },
      {
        heading: 'Duas formas de começar',
        body: [
          'Se a liga gira em torno do Brasileirão, já dá para reservar o grupo da Série A 2027. Ele fica em pré-temporada, e os jogos entram quando forem carregados. Assim a turma fica reunida antes da primeira rodada.',
          `Se a liga quer jogar agora, escolha a Premier League ou a Liga dos Campeões. Quem chega no meio da temporada começa com zero pontos no que já passou e disputa a partir das rodadas ainda abertas.`,
        ],
      },
    ],
    faq: [
      {
        question: 'O Cartola acabou, e agora?',
        answer:
          'A Globo anunciou que a temporada 2026 é a última do Cartola. Quem organizava liga de amigos por lá pode montar um bolão de placar no Palpitaê: grupo privado, convite por link e ranking automático. O formato é de placar exato, sem escalação de jogadores.',
      },
      {
        question: 'O Palpitaê substitui o fantasy de escalação?',
        answer:
          'Não. O Palpitaê é bolão de placar entre amigos. Não há mercado de atletas, scouts nem time escalado por rodada. Quem busca fantasy de escalação precisa de outro produto.',
      },
      {
        question: 'Precisa pagar para criar a liga?',
        answer:
          'Não. Criar o grupo, convidar participantes, palpitar e acompanhar a classificação é gratuito.',
      },
      {
        question: 'Dá para criar o grupo do Brasileirão 2027 antes dos jogos?',
        answer:
          'Sim, já dá. O grupo fica em pré-temporada, e os jogos entram nele quando forem carregados. A partir daí os membros passam a palpitar.',
      },
      {
        question: 'Quais competições dá para jogar agora?',
        answer:
          `${catalogFaqAnswer()} A Série A 2027 está em pré-temporada. A lista muda conforme as temporadas avançam.`,
      },
      {
        question: 'O Palpitaê movimenta dinheiro?',
        answer:
          'Não. O app registra palpites e calcula pontos. Não há depósito, Pix nem prêmio em dinheiro pago pela plataforma.',
      },
    ],
    related: [
      'bolao-do-brasileirao',
      'bolao-online-gratis',
      'como-organizar-um-bolao',
      'regras-e-pontuacao-de-bolao',
    ],
    published: '2026-12-09',
    updated: '2026-12-24',
  },
  {
    slug: 'bolao-copa-do-mundo',
    title: 'Como fazer um bolão da Copa do Mundo',
    teaser:
      'Como montar um bolão da Copa do Mundo com os amigos: fase de grupos, mata-mata, pontuação por placar e como manter a galera engajada até a grande final.',
    description:
      'Monte um bolão da Copa do Mundo com os amigos: fase de grupos, mata-mata, regras de pontuação e como manter todo mundo palpitando até a final.',
    intro:
      'A Copa do Mundo é o maior evento do futebol e um dos melhores momentos para fazer bolão com os amigos. São semanas de jogos diários, surpresas na fase de grupos e mata-mata até a final. Veja como organizar o seu bolão e aproveitar cada partida.',
    sections: [
      {
        heading: 'Por que a Copa do Mundo é perfeita para bolão',
        body: [
          'Diferente de um campeonato de pontos corridos, a Copa concentra muita emoção em poucas semanas: fase de grupos com surpresas, oitavas, quartas, semis e final. Cada rodada elimina times, o que mantém a tensão alta até o último jogo.',
          'A Copa também é acessível para quem não acompanha futebol o ano inteiro. A atenção de todo mundo facilita o engajamento, e qualquer pessoa tem uma opinião sobre quem vai longe.',
        ],
      },
      {
        heading: 'Regras para a fase de grupos',
        body: [
          'Na fase de grupos cada seleção joga três partidas, e o palpite de placar exato ou resultado funciona igual a qualquer bolão. O sistema clássico dá 3 pontos para o placar exato e 1 ponto para quem acerta só o resultado (vitória, empate ou derrota).',
          'Vale combinar se o bolão cobre todos os jogos da fase de grupos ou só a partir das oitavas. Cobrir tudo dá mais pontos para quem acompanha desde o início e mantém o grupo ativo nas primeiras semanas.',
        ],
      },
      {
        heading: 'Como pontuar no mata-mata',
        body: [
          'No mata-mata o jogo pode ir para prorrogação e pênaltis. Combine antes se o palpite vale pelo placar dos 90 minutos ou pelo placar ao fim da prorrogação. No Palpitae vale o placar ao fim da prorrogação, sem os gols da disputa de pênaltis. Um 2 a 2 depois de 120 minutos conta como empate de 2 a 2.',
          'Nos jogos eliminatórios de partida única, quem palpitou empate no Palpitae também escolhe quem vence nos pênaltis. Acertar dá um bônus de 1 ponto por padrão, e quem cria o grupo pode ajustar esse valor de 0 a 10.',
          'Alguns grupos dão mais pontos nas fases finais, já que os jogos ficam mais decisivos. Uma opção simples: manter a pontuação igual em todas as fases e fazer as semifinais e a final valerem em dobro. Cria tensão no fim sem complicar as regras.',
        ],
      },
      {
        heading: 'Bolão da Copa no Palpitae',
        body: [
          'No Palpitae você cria um grupo privado gratuito e convida os amigos por link. Cada um dá seus palpites antes de cada jogo, e a pontuação é calculada automaticamente a cada resultado. A classificação do grupo atualiza sozinha.',
          `A Copa do Mundo 2026 terminou. Os bolões dela no Palpitae tiveram fase de grupos, chaveamento do mata-mata e palpite de pênaltis. ${catalogFaqAnswer()}`,
        ],
      },
    ],
    related: [
      'regras-e-pontuacao-de-bolao',
      'como-organizar-um-bolao',
      'o-que-e-bolao-de-futebol',
      'leve-sua-liga',
    ],
    published: '2026-08-02',
    updated: '2026-12-19',
  },
  {
    slug: 'bolao-de-empresa',
    title: 'Bolão na empresa: como organizar com os colegas',
    teaser:
      'Como montar um bolão entre colegas de trabalho: quem organiza, que regras usar, como evitar atrito e como manter o clima leve até o fim do campeonato.',
    description:
      'Bolão de empresa grátis e sem planilha: monte o grupo da equipe, defina a pontuação e acompanhe o ranking a cada rodada. Sem dinheiro, só pontos.',
    intro:
      'Bolão no trabalho vira assunto no grupo da equipe toda segunda. Para dar certo, alguém precisa organizar, as regras precisam estar claras desde o primeiro jogo e ninguém deveria passar a semana somando pontos em planilha.',
    sections: [
      {
        heading: 'Por que fazer um bolão na empresa',
        body: [
          'Um bolão aproxima gente de áreas que quase não conversam. A pessoa do financeiro e a do suporte passam a discutir o mesmo jogo, e a classificação vira assunto em qualquer intervalo. Em equipes remotas o efeito é parecido. O bolão dá um motivo leve para o grupo trocar mensagens que não sejam sobre trabalho.',
          'O formato também funciona para quem não acompanha futebol. Num bolão de pontos, um palpite dado no chute às vezes vence o de quem assiste a todos os jogos, e isso deixa a disputa aberta para todo mundo.',
        ],
      },
      {
        heading: 'Escolha quem organiza e qual campeonato',
        body: [
          'Defina uma pessoa responsável. Ela cria o grupo, envia o convite, tira dúvidas sobre as regras e decide os casos que ninguém previu. Não precisa ser alguém da liderança. Costuma funcionar melhor com quem gosta de futebol e tem paciência para lembrar a turma de palpitar.',
          'Depois escolha o campeonato. A Copa do Mundo concentra muitos jogos em poucas semanas e atrai até quem ignora futebol no resto do ano. O Brasileirão tem 38 rodadas ao longo do ano, com jogo quase toda semana, e serve para um bolão que acompanha o ano inteiro. Para um primeiro bolão de empresa, um torneio curto é mais fácil de levar até o fim.',
        ],
      },
      {
        heading: 'Escreva as regras antes do primeiro jogo',
        body: [
          'No trabalho, regra ambígua vira desconforto entre colegas. Antes do primeiro jogo, deixe por escrito quanto vale cada acerto, até quando dá para mudar o palpite e o que acontece com jogo adiado. O modelo mais usado dá 3 pontos para o placar exato e 1 ponto para quem acerta só o resultado.',
          'Se parte da equipe nunca participou de bolão, use só o resultado: vitória do mandante, empate ou vitória do visitante. Fica fácil de explicar e qualquer pessoa palpita em poucos segundos.',
          'Decida também se os palpites dos colegas ficam visíveis antes do jogo. Esconder os palpites até o jogo começar impede que alguém copie o palpite de quem está liderando.',
        ],
      },
      {
        heading: 'Cuidado com prêmio em dinheiro',
        body: [
          'Bolão de empresa funciona bem sem dinheiro. Um prêmio simbólico basta, como escolher o restaurante do próximo almoço da equipe. Quando entra dinheiro, alguém precisa cobrar e guardar o valor, e o bolão pode esbarrar nas regras internas.',
          'Se a empresa tiver política sobre jogos, rifas ou sorteios entre funcionários, consulte o RH antes de anunciar o bolão. Antes de escolher a plataforma para a equipe, veja como conferir se o bolão online é grátis de verdade e não pede depósito nem cadastro em casa de apostas.',
        ],
        inlineLinks: [
          {
            text: 'como conferir se o bolão online é grátis de verdade',
            href: '/guias/bolao-online-gratis/',
          },
        ],
      },
      {
        heading: 'Mantenha a equipe engajada',
        body: [
          'Bolão de empresa costuma morrer por esquecimento. Quem perde uma rodada fica para trás e desanima. Lembrete antes da rodada e classificação fácil de consultar seguram a participação.',
          'Títulos paralelos, como melhor da rodada ou mais placares exatos, mantêm palpitando quem já não briga pelo topo.',
        ],
      },
      {
        heading: 'Como montar o bolão da empresa no Palpitae',
        body: [
          'No Palpitae cada pessoa entra com a conta Google e o organizador cria um grupo privado gratuito. Na criação ele escolhe a pontuação: clássica (3 pontos pelo placar exato e 1 pelo resultado), só placar exato, só vencedor ou valores personalizados. Também define se os palpites dos outros aparecem em tempo real ou ficam ocultos até o jogo começar. Essas regras ficam fixas depois que o grupo é criado, então ninguém muda a pontuação no meio do campeonato.',
          'O convite vai por link ou código, que dá para colar no canal da equipe. Cada grupo aceita até 50 participantes. Em empresas maiores, dá para criar um grupo por área. Cada palpite trava no horário de início do jogo, os resultados entram sozinhos e a classificação se atualiza a cada partida. O app manda um lembrete por e-mail na manhã da rodada para quem ainda não palpitou, e cada pessoa pode desligar o aviso nas configurações.',
          'Dá para entrar no meio da temporada. Quem chega com o campeonato em andamento começa com 0 pontos no que já passou e disputa a partir das rodadas ainda abertas. Não há importação de planilha: cada colega registra os próprios palpites. Se a pessoa já joga o mesmo campeonato em outro grupo do Palpitae, aí sim dá para importar esses palpites entre grupos.',
        ],
      },
    ],
    faq: [
      {
        question: 'Precisa pagar para fazer o bolão da empresa no Palpitae?',
        answer:
          'Não. Criar o grupo, convidar os colegas, palpitar e acompanhar a classificação é gratuito.',
      },
      {
        question: 'Quantas pessoas cabem em um grupo?',
        answer:
          'Até 50 participantes por grupo. Para equipes maiores, crie um grupo por área ou por time e compare os líderes de cada um.',
      },
      {
        question: 'Colegas que não entendem de futebol conseguem participar?',
        answer:
          'Sim. No modo só vencedor, o palpite é um clique entre mandante, empate e visitante. O app mostra os jogos da rodada com data e horário.',
      },
      {
        question: 'O bolão precisa ter prêmio em dinheiro?',
        answer:
          'Não, e o Palpitae não movimenta dinheiro. O app registra palpites e calcula pontos. Qualquer prêmio fica por conta do grupo, e em empresa os prêmios simbólicos evitam cobrança e conflito com regras internas.',
      },
      {
        question: 'Dá para entrar no meio da temporada?',
        answer:
          'Sim. A pontuação inicial é real: 0 pontos no que já passou, e a pessoa disputa a partir das rodadas ainda abertas. Não há ajuste manual de placares antigos.',
      },
      {
        question: 'Dá para importar a planilha do bolão da empresa?',
        answer:
          'Não. O Palpitae não importa planilha. Cada participante registra os próprios palpites depois de entrar. A importação disponível é só entre grupos do próprio Palpitae, quando alguém já joga o mesmo campeonato em outro grupo.',
      },
    ],
    related: [
      'bolao-online-gratis',
      'planilha-de-bolao',
      'como-organizar-um-bolao',
      'regras-e-pontuacao-de-bolao',
    ],
    published: '2026-10-05',
    updated: '2026-11-29',
  },
  {
    slug: 'bolao-online-gratis',
    title: 'Criar bolão online grátis: como funciona',
    h1: 'Como escolher e testar um app de bolão online grátis',
    teaser:
      'O que checar antes de convidar o grupo para um app de bolão grátis, como diferenciar bolão de casa de apostas e como testar o Palpitae.',
    description:
      'Criar bolão online grátis em 3 passos: entre com o Google, crie o grupo e mande o link. Palpites pelo celular e pontuação calculada a cada jogo.',
    intro:
      'Nem todo site que promete bolão online grátis permite disputar a temporada inteira sem cobrança nem pedido de depósito. Este guia lista o que conferir antes de convidar os amigos e mostra como testar cada item no Palpitae, direto no navegador.',
    sections: [
      {
        heading: 'Como criar um bolão grátis em 3 passos',
        body: [],
        items: [
          'Entre no Palpitae com sua conta Google.',
          'Crie o grupo com um nome e um campeonato. Antes de confirmar, toque em Regras do grupo para conferir a pontuação e a visibilidade dos palpites.',
          'Mande o link de convite para os amigos.',
        ],
      },
      {
        heading: 'Como saber se o site é um bolão ou uma casa de apostas',
        body: [
          'Um bolão entre amigos registra palpites de placar, soma pontos conforme a regra do grupo e mostra a classificação de quem participa. Uma casa de apostas recebe dinheiro, aplica odds e paga prêmios financeiros conforme o resultado.',
          'Se o site pede depósito para palpitar e paga conforme as odds, é casa de apostas. Se cobra só pelo uso do app, é um bolão pago.',
          'No Palpitae não existe fluxo de pagamento, carteira, Pix, odds nem prêmio em dinheiro. A plataforma guarda os palpites, calcula os pontos e exibe a classificação do grupo.',
        ],
      },
      {
        heading: 'Tabela de conferência para escolher um app grátis',
        body: [
          'Antes de compartilhar o link no grupo de mensagens, crie um grupo de teste e confira sete pontos.',
        ],
        table: {
          caption: 'O que conferir num app de bolão online grátis e como o Palpitae responde em cada item',
          headers: ['Critério', 'O que conferir', 'Como funciona no Palpitae'],
          rows: [
            [
              'Custo para o grupo',
              'Se criar o grupo, convidar e ver a classificação têm cobrança depois de algumas rodadas.',
              'Grátis para criar grupos, convidar participantes, palpitar e acompanhar o ranking.',
            ],
            [
              'Depósito, Pix ou cartão',
              'Se a página pede dados financeiros ou saldo antes de liberar os palpites.',
              'Não pede depósito, Pix, cartão nem pagamento. Não usa odds e não paga prêmio em dinheiro.',
            ],
            [
              'Limite de participantes',
              'Se o teto do plano gratuito comporta todo mundo que vai jogar.',
              'Até 50 participantes por grupo, e cada conta pode entrar em até 50 grupos.',
            ],
            [
              'Trava do palpite',
              'Se o sistema bloqueia edição quando a partida começa, e o que acontece com jogo adiado.',
              'Cada palpite trava no horário de início ou quando o jogo entra em andamento. Jogo adiado segue aberto até a nova data.',
            ],
            [
              'Instalação',
              'Se os convidados precisam baixar app na loja ou se tudo roda no navegador.',
              'Roda no navegador do celular ou do computador, sem instalar aplicativo.',
            ],
            [
              'Login e dados pedidos',
              'Quais dados a conta exige no cadastro e quem enxerga os palpites.',
              'Login com a conta Google, que envia nome, e-mail, foto de perfil e identificador da conta. Nada é publicado no Google, e os palpites só aparecem dentro do grupo.',
            ],
            [
              'Regras e visibilidade',
              'Se a pontuação e a exibição dos palpites alheios ficam travadas depois da criação.',
              'Quatro modos de pontuação escolhidos ao criar o grupo, com opção de ocultar palpites até o jogo começar. Pontuação base e visibilidade não mudam depois da criação.',
            ],
          ],
        },
      },
      {
        heading: 'Como testar um app antes de convidar a turma',
        body: [
          'Para fazer o teste de cinco minutos, escolha um campeonato com jogos abertos para palpites. Dê preferência aos da seção “Em andamento”. Se ainda não houver jogos abertos, deixe o teste do palpite para quando a rodada estiver disponível.',
        ],
        figure: {
          src: '/screenshots/guias/criar-grupo-pontuacao.png',
          webp: '/screenshots/guias/criar-grupo-pontuacao.webp',
          alt: 'Formulário Criar grupo do Palpitae com nome, campeonato, modos de pontuação, visibilidade dos palpites e jogo em dobro',
          caption:
            'Na criação do grupo você escolhe pontuação, visibilidade dos palpites e jogo em dobro antes de convidar alguém.',
          width: 328,
          height: 1034,
        },
      },
      {
        heading: 'Conferir a trava e o estado dos palpites',
        body: [
          'Em seguida, abra a tela de palpites para conferir como cada partida marca o horário de fechamento e indica se o palpite foi salvo. No Palpitae, o topo da rodada mostra quantos jogos faltam e quanto tempo resta para o próximo fechar, e cada partida exibe se o palpite já foi salvo ou ainda está pendente.',
          'Depois de salvar um palpite de teste, mande o link de convite para uma segunda pessoa ou abra no computador para confirmar que a entrada funciona sem baixar aplicativo. No Palpitae, o convite vai por link ou código, e o app ainda envia um lembrete por e-mail na manhã de dias com jogo para quem tem palpite pendente, com opção de desligar o aviso em Configurações.',
        ],
        figure: {
          src: '/screenshots/palpites.png',
          webp: '/screenshots/palpites.webp',
          alt: 'Aba Palpitar do Palpitae no celular com placares de jogos, contagem de tempo até o próximo fechamento, indicação de palpite salvo ou não salvo e botão Salvar 1 palpite',
          caption:
            'A aba Palpitar mostra a contagem para o próximo jogo travar e distingue o que já foi salvo do que está pendente.',
          width: 315,
          height: 459,
        },
      },
      {
        heading: 'Quando vale usar outro formato',
        body: [
          'Se a turma tiver mais de 50 pessoas num único ranking geral, um grupo do Palpitae não comporta todo mundo junto. Nesse caso, é possível dividir os participantes em grupos menores, como por setor ou por turma, ou usar uma planilha própria.',
          'Quem precisa pontuar critérios fora do placar dos jogos, como artilheiro ou campeão antes do torneio, também vai encontrar mais liberdade em uma planilha. Para saber quando cada modelo compensa, consulte o guia sobre quando trocar a planilha por um app.',
          'Se a dúvida for sobre sistemas de pontuação ou sobre como estruturar o grupo do zero, os guias de regras e pontuação de bolão e de como organizar um bolão cobrem esses pontos.',
        ],
        inlineLinks: [
          { text: 'quando trocar a planilha por um app', href: '/guias/planilha-de-bolao/' },
          { text: 'regras e pontuação de bolão', href: '/guias/regras-e-pontuacao-de-bolao/' },
          { text: 'como organizar um bolão', href: '/guias/como-organizar-um-bolao/' },
        ],
      },
    ],
    faq: [
      {
        question: 'O Palpitae é uma casa de apostas?',
        answer:
          'Não. O Palpitae é um app de bolão entre amigos, gratuito e sem depósito. Não há Pix, cartão, odds nem prêmio em dinheiro.',
      },
      {
        question: 'Preciso baixar aplicativo para participar?',
        answer:
          'Não. O Palpitae funciona no navegador do celular ou do computador. Basta abrir o link de convite e entrar com a conta Google.',
      },
      {
        question: 'Quais campeonatos estão disponíveis?',
        answer: `${catalogFaqAnswer()} Na pré-temporada, dá para criar o grupo mesmo que ainda não haja jogos para palpitar.`,
      },
      {
        question: 'Quantas pessoas cabem em cada grupo grátis?',
        answer:
          'Até 50 participantes por grupo. Para turmas maiores, dá para dividir em mais de um grupo, já que cada conta pode participar de até 50 grupos.',
      },
      {
        question: 'Dá para mudar o palpite depois de enviado?',
        answer:
          'Sim, até o jogo começar.',
      },
    ],
    related: [
      'como-organizar-um-bolao',
      'planilha-de-bolao',
      'bolao-de-empresa',
      'bolao-do-brasileirao',
    ],
    published: '2026-10-05',
    updated: '2026-12-31',
  },
  {
    slug: 'planilha-de-bolao',
    title: 'Quando trocar a planilha de bolão por um app',
    teaser:
      'Planilha de bolão ou app de bolão: quanto trabalho cada um dá, onde surgem os erros de pontuação e quando a planilha ainda faz sentido.',
    description:
      'Planilha de bolão no Excel ou no Google Sheets, ou app de bolão online? Compare o trabalho de cada formato, os erros de pontuação e a trava dos palpites.',
    intro:
      'A planilha é o jeito clássico de organizar bolão: uma aba com os jogos, uma coluna por participante e fórmulas para somar os pontos. A planilha dá conta de grupos pequenos. Com grupo grande ou campeonato de dezenas de rodadas, a manutenção pesa.',
    sections: [
      {
        heading: 'Como funciona uma planilha de bolão',
        body: [
          'Uma planilha de bolão típica tem os jogos nas linhas, os palpites de cada participante ao lado do placar real e uma fórmula que compara os dois. Com o palpite nas colunas C e D e o placar real em E e F, a fórmula =SE(E(C2=E2;D2=F2);3;SE(SINAL(C2-D2)=SINAL(E2-F2);1;0)) dá 3 pontos pelo placar exato, 1 pelo resultado e 0 no resto. A função E confere se os gols dos dois times batem. A função SINAL devolve 1, 0 ou -1 conforme o mandante vence, empata ou perde, então comparar os dois sinais confere o resultado.',
          'Uma aba de classificação soma os pontos de cada participante e ordena a lista.',
          'Montar a primeira versão leva uma tarde. Depois disso, o organizador precisa recolher os palpites antes de cada rodada, copiar para a planilha, digitar os placares oficiais e conferir se as fórmulas pegaram todas as linhas.',
          'Planilhas prontas baixadas da internet já trazem a tabela do campeonato e as fórmulas. Elas poupam a montagem. O recolhimento dos palpites e a digitação dos placares continuam manuais, rodada após rodada.',
        ],
      },
      {
        heading: 'Onde a planilha costuma dar problema',
        body: [
          'Palpite que chega por mensagem não tem horário confiável. Alguém sempre manda depois do apito inicial, e o organizador precisa decidir se aceita. Sem horário registrado, a discussão fica na palavra de cada um.',
          'Um placar lançado na linha errada ou uma fórmula arrastada só até a metade da coluna muda a classificação, e o erro só aparece quando alguém reclama. Num campeonato de pontos corridos com 380 jogos, são centenas de células para conferir.',
          'A planilha só anda quando o organizador atualiza. Se ele perde o interesse no meio da temporada, a classificação congela na última rodada que ele lançou.',
        ],
      },
      {
        heading: 'O que um app de bolão faz no lugar da planilha',
        body: [
          'Num app de bolão online grátis, cada participante preenche os próprios palpites. O sistema guarda o horário, trava o palpite quando o jogo começa e busca o placar oficial sozinho. A pontuação segue a regra definida na criação do grupo e é aplicada igual para todos.',
          'O organizador deixa de ser digitador. Ele cria o grupo, manda o convite e palpita como os outros. A classificação fica disponível a qualquer hora, sem esperar ninguém atualizar o arquivo.',
        ],
        inlineLinks: [{ text: 'app de bolão online grátis', href: '/guias/bolao-online-gratis/' }],
      },
      {
        heading: 'Quando a planilha ainda faz sentido',
        body: [
          'A planilha funciona bem em grupos muito pequenos, com poucos jogos, ou quando a regra é tão específica que nenhum app oferece, como pontuar artilheiro, campeão e vice antes do torneio. Também serve para quem gosta de montar fórmulas e acompanhar estatísticas próprias.',
          'Num campeonato de 38 rodadas, o organizador digita 380 placares. Nesses casos um app economiza horas do organizador e encerra a discussão sobre palpite atrasado.',
        ],
      },
      {
        heading: 'Trocar a planilha pelo Palpitae',
        body: [
          'No Palpitae você cria o grupo de graça e escolhe a regra de pontuação: clássica (3 pontos pelo placar exato e 1 pelo resultado), só placar exato, só vencedor ou valores personalizados de 0 a 10. Depois manda o link de convite no mesmo grupo de WhatsApp onde a planilha circulava.',
          'Os resultados chegam automaticamente, cada palpite trava no início do próprio jogo e a classificação se atualiza a cada partida. O app conta os placares exatos de cada participante, que na planilha exigem uma coluna extra de fórmula.',
        ],
      },
    ],
    faq: [
      {
        question: 'Qual fórmula usar para pontuar uma planilha de bolão?',
        answer:
          'Com o palpite nas colunas C e D e o placar real em E e F, use =SE(E(C2=E2;D2=F2);3;SE(SINAL(C2-D2)=SINAL(E2-F2);1;0)) para a pontuação clássica de 3 pontos pelo placar exato, 1 pelo resultado e 0 no resto. A função E confere se os gols dos dois times batem. A função SINAL devolve 1, 0 ou -1 conforme o mandante vence, empata ou perde, então comparar os dois sinais confere o resultado.',
      },
      {
        question: 'Dá para importar a planilha antiga para o Palpitae?',
        answer:
          'Não. No Palpitae cada participante registra os próprios palpites a partir do momento em que entra no grupo. Com o campeonato em andamento, o mais simples é começar o grupo na rodada seguinte.',
      },
      {
        question: 'Quanto custa usar um app de bolão?',
        answer:
          'Depende do app. No Palpitae, criar grupos, convidar participantes e acompanhar a classificação é gratuito.',
      },
    ],
    related: [
      'bolao-online-gratis',
      'bolao-de-empresa',
      'como-organizar-um-bolao',
      'regras-e-pontuacao-de-bolao',
    ],
    published: '2026-10-05',
    updated: '2026-10-05',
  },
  {
    slug: 'dicas-para-acertar-palpites',
    title: 'Dicas para acertar mais palpites no bolão',
    teaser:
      'Dicas para palpitar melhor no bolão: quais placares mais saem, quando arriscar o empate e como a regra de pontuação muda a estratégia.',
    description:
      'Dicas para acertar mais palpites no bolão: placares mais comuns, peso do mando de campo, quando arriscar o empate e como a pontuação muda a estratégia.',
    intro:
      'Ninguém acerta todos os placares, e é isso que deixa o bolão divertido. Alguns hábitos aumentam a média de pontos ao longo do campeonato. As dicas abaixo valem para qualquer bolão que pontua placar exato e resultado.',
    sections: [
      {
        heading: 'Entenda o que a regra de pontuação premia',
        body: [
          'Antes de palpitar, leia a regra do grupo. No sistema clássico, o placar exato vale 3 pontos e o resultado vale 1. Um placar exato vale três acertos de resultado. Errar o vencedor zera o palpite, então escolha o resultado primeiro.',
          'Se o grupo pontua só o vencedor, esqueça os gols e pense apenas em quem ganha. Se pontua só o placar exato, vale escolher sempre os placares que mais acontecem.',
        ],
      },
      {
        heading: 'Placares baixos saem mais',
        body: [
          'A maioria dos jogos de futebol termina com poucos gols. Placares como 1 a 0, 1 a 1, 2 a 1 e 0 a 0 aparecem com mais frequência do que 3 a 2 ou 4 a 1. Na dúvida, um placar baixo coerente com o vencedor que você espera tem mais chance de cravar.',
          'O 3 a 0 para o favorito sai menos que 1 a 0 ou 2 a 0. Se o vencedor estiver certo, você leva o ponto de resultado com qualquer um dos três, e o placar mais modesto tem mais chance de valer os 3 pontos.',
        ],
      },
      {
        heading: 'Mando de campo e momento dos times',
        body: [
          'Em campeonatos nacionais, o mandante vence com mais frequência do que o visitante. Quando dois times estão próximos na tabela, o mando serve de critério de desempate.',
          'Olhe também os últimos jogos, os desfalques anunciados e o calendário. Um time que jogou no meio da semana por outra competição costuma poupar titulares no fim de semana, e isso muda o favoritismo.',
          'Desconfie da paixão pelo seu time. Palpitar sempre a favor dele, ou sempre contra o rival, tira pontos. Quando a dúvida for grande, palpite o que a tabela indica.',
        ],
      },
      {
        heading: 'Quando arriscar o empate',
        body: [
          'O empate é o resultado mais difícil de prever, e muita gente evita palpitar nele. Por isso um empate acertado costuma valer pontos que pouca gente no grupo fez. Jogos entre times do mesmo nível, clássicos regionais e partidas em que o empate serve aos dois lados são bons candidatos.',
          'Em campeonatos de pontos corridos, boa parte dos jogos termina empatada. Quem nunca palpita empate abre mão desses pontos a temporada inteira.',
        ],
      },
      {
        heading: 'No mata-mata, pense no contexto do confronto',
        body: [
          'Em jogos de ida e volta, o time que venceu a ida por boa vantagem costuma jogar a volta com mais cautela, e o placar tende a ser baixo.',
          'No Palpitae vale o placar ao fim da prorrogação, sem contar a disputa de pênaltis. Nos jogos eliminatórios de partida única, quem palpita empate também escolhe quem vence nos pênaltis e ganha pontos extras se acertar.',
        ],
      },
      {
        heading: 'Consistência ganha bolão longo',
        body: [
          'Em campeonatos longos, como o Brasileirão com 38 rodadas, quem lidera no fim costuma ser quem palpitou em todos os jogos. Um palpite esquecido vale zero. Preencha a rodada com antecedência e ajuste perto do jogo se surgir alguma notícia.',
          'No Palpitae dá para editar cada palpite até o apito inicial, o app manda um lembrete por e-mail na manhã da rodada para quem ainda não palpitou e a classificação mostra também quantos placares exatos cada participante acertou.',
        ],
      },
    ],
    faq: [
      {
        question: 'Qual é o placar mais comum no futebol?',
        answer:
          'Na maioria das ligas, 1 a 0 e 1 a 1 estão entre os placares mais frequentes, seguidos de 2 a 1, 2 a 0 e 0 a 0. Jogos com cinco gols ou mais são raros.',
      },
      {
        question: 'Vale mais arriscar o placar exato ou garantir o resultado?',
        answer:
          'No sistema clássico (3 pontos pelo placar, 1 pelo resultado), o placar exato só pontua se o vencedor estiver certo. Escolha primeiro o resultado mais provável e, dentro dele, o placar mais comum.',
      },
      {
        question: 'Posso ver os palpites dos outros antes de palpitar?',
        answer:
          'Depende da configuração do grupo. No Palpitae, quem cria o grupo escolhe se os palpites aparecem em tempo real ou ficam ocultos. Nos grupos com palpites ocultos, os palpites dos outros aparecem quando o jogo começa.',
      },
    ],
    related: [
      'regras-e-pontuacao-de-bolao',
      'bolao-do-brasileirao',
      'o-que-e-bolao-de-futebol',
      'bolao-copa-do-mundo',
    ],
    published: '2026-10-05',
    updated: '2026-10-05',
  },
]

function guidePath(slug: string): string {
  return `/guias/${slug}/`
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function renderParagraph(text: string, inlineLinks?: GuideInlineLink[]): string {
  if (!inlineLinks?.length) return `<p>${escapeHtml(text)}</p>`
  const matches: { start: number; end: number; link: GuideInlineLink }[] = []
  for (const link of inlineLinks) {
    const start = text.indexOf(link.text)
    if (start === -1) continue
    const end = start + link.text.length
    if (matches.some((m) => start < m.end && end > m.start)) continue
    matches.push({ start, end, link })
  }
  if (!matches.length) return `<p>${escapeHtml(text)}</p>`
  matches.sort((a, b) => a.start - b.start)
  let out = ''
  let cursor = 0
  for (const { start, end, link } of matches) {
    out += escapeHtml(text.slice(cursor, start))
    out += `<a href="${escapeHtml(link.href)}">${escapeHtml(link.text)}</a>`
    cursor = end
  }
  out += escapeHtml(text.slice(cursor))
  return `<p>${out}</p>`
}

function renderTable(table: GuideTable): string {
  const headers = table.headers.map((h) => `<th scope="col">${escapeHtml(h)}</th>`).join('')
  const rows = table.rows
    .map(
      (row) =>
        `<tr>${row
          .map(
            (cell, i) =>
              `<td data-label="${escapeHtml(table.headers[i] ?? '')}">${escapeHtml(cell)}</td>`,
          )
          .join('')}</tr>`,
    )
    .join('\n')
  return `<div class="table-wrap">\n<table>\n<caption>${escapeHtml(table.caption)}</caption>\n<thead><tr>${headers}</tr></thead>\n<tbody>\n${rows}\n</tbody>\n</table>\n</div>`
}

function renderFigure(figure: GuideFigure): string {
  const img = `<img src="${escapeHtml(figure.src)}" alt="${escapeHtml(figure.alt)}" width="${figure.width}" height="${figure.height}" loading="lazy" decoding="async" />`
  const picture = figure.webp
    ? `<picture><source srcset="${escapeHtml(figure.webp)}" type="image/webp" />${img}</picture>`
    : img
  const caption = figure.caption
    ? `\n  <figcaption>${escapeHtml(figure.caption)}</figcaption>`
    : ''
  return `<figure class="shot">\n  ${picture}${caption}\n</figure>`
}

const PAGE_TOKENS = [
  'bg',
  'surface',
  'surface-elevated',
  'border',
  'text-primary',
  'text-secondary',
  'action',
  'on-action',
  'action-hover',
  'accent',
  'focus',
  'bar',
  'on-bar',
  'bar-muted',
  'bar-accent',
  'bar-line',
]

const TOKEN_LINE = new RegExp(
  `^(?:color-scheme|--color-(?:${PAGE_TOKENS.join('|')})|--shadow-lg|--ease-(?:out|color)|--duration-(?:color|press)|--scale-press|--font-size-xs|--line-height-tight):[^;]+;$`,
)

function themeTokens(sheet: string, selector: string): string {
  const start = sheet.indexOf(`\n${selector} {`)
  if (start === -1) throw new Error(`Bloco ${selector} não encontrado em variables.css`)
  const lines = sheet
    .slice(start, sheet.indexOf('\n}', start))
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => TOKEN_LINE.test(line))
  return `${selector}{${lines.join('')}}`
}

const VARIABLES_CSS = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), '../src/styles/variables.css'),
  'utf8',
)

const TOKENS_CSS = [':root', ':root[data-theme="light"]']
  .map((selector) => themeTokens(VARIABLES_CSS, selector))
  .join('\n')

const LIGHT_TOKEN_BODY = themeTokens(VARIABLES_CSS, ':root[data-theme="light"]').slice(
  ':root[data-theme="light"]{'.length,
  -1,
)
const LIGHT_SYSTEM_CSS = `@media (prefers-color-scheme: light){:root:not([data-theme]){${LIGHT_TOKEN_BODY}}}`

const PAGE_CSS = `
${TOKENS_CSS}
${LIGHT_SYSTEM_CSS}
*,*::before,*::after{box-sizing:border-box;margin:0;padding:0}
html{background:var(--color-bg);font-size:100%;-webkit-text-size-adjust:100%;-webkit-tap-highlight-color:transparent}
body{background:var(--color-bg);color:var(--color-text-primary);font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Oxygen,Ubuntu,Cantarell,sans-serif;line-height:1.6;overflow-wrap:break-word;-webkit-font-smoothing:antialiased;-moz-osx-font-smoothing:grayscale}
a{color:var(--color-accent);text-decoration:none}
a:focus-visible{outline:2px solid var(--color-focus);outline-offset:2px}
img{display:block;max-width:100%}
.wrap{max-width:720px;margin:0 auto;padding:0 20px 64px}
header.site{background:var(--color-bar);border-bottom:1px solid var(--color-bar-line);padding-top:env(safe-area-inset-top,0px)}
header.site .inner{display:flex;align-items:center;justify-content:space-between;gap:16px;max-width:720px;min-height:60px;margin:0 auto;padding:4px max(20px,env(safe-area-inset-right)) 4px max(20px,env(safe-area-inset-left))}
header.site .brand{display:flex;align-items:center;min-height:44px}
header.site .brand img{height:26px;width:auto}
header.site .navcta{display:inline-flex;align-items:center;flex-shrink:0;min-height:44px;padding:8px 20px;border-radius:.5rem;background:var(--color-action);color:var(--color-on-action);font-size:.875rem;font-weight:600;line-height:1.25;transition:background-color var(--duration-color) var(--ease-color),transform var(--duration-press) var(--ease-out)}
header.site a:focus-visible{outline:2px solid var(--color-bar-accent);outline-offset:2px}
nav.crumbs{font-size:.875rem;color:var(--color-text-secondary);padding:16px 0 4px}
nav.crumbs a{color:var(--color-text-secondary);text-decoration:underline;text-underline-offset:3px}
h1{font-size:1.875rem;line-height:1.25;margin:12px 0 16px;text-wrap:balance}
h2{font-size:1.25rem;line-height:1.3;margin:36px 0 12px}
p{margin:0 0 16px}
article ul{margin:0 0 16px;padding-left:20px}
article li+li{margin-top:8px}
article p a{text-decoration:underline;text-underline-offset:3px}
.table-wrap{overflow-x:auto;margin:16px 0 24px}
article table{width:100%;border-collapse:collapse;background:var(--color-surface);border-radius:.75rem;overflow:hidden;font-size:.9375rem;line-height:1.45}
article caption{caption-side:top;text-align:left;color:var(--color-text-secondary);font-size:.875rem;margin-bottom:8px}
article th,article td{padding:10px 12px;text-align:left;vertical-align:top;border-bottom:1px solid var(--color-border)}
article th{font-weight:600;color:var(--color-text-primary);background:var(--color-surface-elevated)}
article tr:last-child td{border-bottom:0}
@media (max-width:520px){article table,article tbody,article tr,article td{display:block;width:100%}article thead{display:none}article caption{display:block}article tr{padding:12px;border-bottom:1px solid var(--color-border)}article tr:last-child{border-bottom:0}article td{padding:2px 0;border:0}article td:first-child{font-weight:600;color:var(--color-text-primary);padding-bottom:4px}article td[data-label]:not(:first-child)::before{content:attr(data-label) ": ";font-weight:600;color:var(--color-text-secondary)}}
.intro{color:var(--color-text-secondary);font-size:1.125rem}
.cta{margin:32px 0 8px;padding:20px;background:var(--color-surface);border-radius:1rem}
.cta strong{display:block;font-size:1.125rem;line-height:1.35}
.cta p{margin:4px 0 16px;color:var(--color-text-secondary)}
.cta .btns{display:flex;flex-direction:column;gap:12px;max-width:360px}
.cta a.btn{display:flex;align-items:center;justify-content:center;min-height:48px;max-width:360px;padding:12px 24px;background:var(--color-action);color:var(--color-on-action);font-weight:700;text-align:center;border-radius:.75rem;transition:background-color var(--duration-color) var(--ease-color),transform var(--duration-press) var(--ease-out)}
.cta .btns a.btn{max-width:none}
header.site .navcta:active,.cta a.btn:active{background:var(--color-action-hover);transform:scale(var(--scale-press))}
footer.site{margin-top:48px;padding-top:24px;border-top:1px solid var(--color-border);color:var(--color-text-secondary);font-size:.875rem}
footer.site a{text-decoration:underline;text-underline-offset:3px}
ul.rows{list-style:none;margin-top:12px;background:var(--color-surface);border-radius:1rem;overflow:hidden}
ul.rows li+li{border-top:1px solid var(--color-border)}
ul.rows a{display:block;padding:14px 16px;transition:background-color var(--duration-color) var(--ease-color)}
ul.rows a:focus-visible{outline-offset:-2px}
ul.rows a:active{background:var(--color-surface-elevated);text-decoration:none}
ul.rows .row-title{display:block;font-size:1.0625rem;font-weight:600;line-height:1.35}
ul.rows .row-teaser{display:block;margin-top:4px;color:var(--color-text-secondary);font-size:.9375rem;line-height:1.5}
nav.related{margin:36px 0 8px}
nav.related h2{margin:0}
nav.related a{font-weight:600}
section.faq h3{font-size:1.0625rem;line-height:1.35;padding-top:16px;margin:0 0 8px;border-top:1px solid var(--color-border)}
figure.shot{max-width:376px;margin:8px auto 28px}
figure.shot picture,figure.shot>img{display:block;padding:8px;background:var(--color-surface-elevated);border-radius:1rem}
figure.shot img{display:block;width:100%;max-width:100%;height:auto;margin:0 auto;border-radius:.75rem}
figure.shot figcaption{margin-top:8px;color:var(--color-text-secondary);font-size:.875rem;line-height:1.45}
@media (hover:hover) and (pointer:fine){a:hover{text-decoration:underline}header.site .navcta:hover,.cta a.btn:hover{background:var(--color-action-hover);text-decoration:none}ul.rows a:hover{background:var(--color-surface-elevated);text-decoration:none}}
@media (prefers-reduced-motion:reduce){:root{--scale-press:1}}
${CONSENT_CSS}
`.trim()

function head(
  path: string,
  title: string,
  description: string,
  jsonLd: object[],
  gaId: string,
  ogType: 'website' | 'article' = 'article',
  imageUrl = OG_IMAGE_URL,
): string {
  const canonical = `${SITE_URL}${path}`
  const ld = jsonLd
    .map((o) => `<script type="application/ld+json">${JSON.stringify(o)}</script>`)
    .join('\n    ')
  return `    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${escapeHtml(title)} — Palpitae</title>
    <meta name="description" content="${escapeHtml(description)}" />
    <meta name="robots" content="index, follow" />
    <link rel="canonical" href="${canonical}" />
    <link rel="icon" type="image/svg+xml" href="/logo.svg" />
    <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
    <meta property="og:type" content="${ogType}" />
    <meta property="og:site_name" content="Palpitae" />
    <meta property="og:title" content="${escapeHtml(title)}" />
    <meta property="og:description" content="${escapeHtml(description)}" />
    <meta property="og:url" content="${canonical}" />
    <meta property="og:locale" content="pt_BR" />
    <meta property="og:image" content="${imageUrl}" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta property="og:image:alt" content="${escapeHtml(ogType === 'article' ? title : SITE_IMAGE_ALT)}" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${escapeHtml(title)}" />
    <meta name="twitter:description" content="${escapeHtml(description)}" />
    <meta name="twitter:image" content="${imageUrl}" />
    <meta name="theme-color" media="(prefers-color-scheme: light)" content="${THEME_COLOR.light}" />
    <meta name="theme-color" media="(prefers-color-scheme: dark)" content="${THEME_COLOR.dark}" />
    <script>${THEME_BOOTSTRAP_SCRIPT}</script>
    <style>${PAGE_CSS}</style>
    ${analyticsHead(gaId)}
    ${ld}`
}

function crumbs(parents: [name: string, href: string][], current: string): string {
  const sep = ' <span aria-hidden="true">›</span> '
  const links = parents.map(([name, href]) => `<a href="${href}">${escapeHtml(name)}</a>`)
  return `<nav class="crumbs" aria-label="Trilha de navegação">${[...links, `<span aria-current="page">${escapeHtml(current)}</span>`].join(sep)}</nav>`
}

function siteHeader(from: string, competitionSlug?: string): string {
  return `<header class="site"><div class="inner"><a class="brand" href="/" aria-label="Ir para a página inicial"><img src="/logo-text.svg" alt="Palpitae" width="102" height="26" /></a><a class="navcta" href="${escapeHtml(loginHref(from, competitionSlug))}">Entrar</a></div></header>`
}
const SITE_FOOTER = `<footer class="site">Palpitae — bolões de futebol online e gratuitos. <a href="/">Voltar ao início</a> · <a href="${PRIVACY_PATH}">Política de privacidade</a><br><a href="https://pedrosatin.com" target="_blank" rel="noreferrer">Feito por Pedro Satin</a> · Contato: <!--email_off--><a href="mailto:${CONTACT_EMAIL}">${CONTACT_EMAIL}</a><!--/email_off--></footer>`

const breadcrumb = (path: string, name: string) => ({
  '@context': 'https://schema.org',
  '@type': 'BreadcrumbList',
  itemListElement: [
    { '@type': 'ListItem', position: 1, name: 'Início', item: `${SITE_URL}/` },
    {
      '@type': 'ListItem',
      position: 2,
      name: 'Guias',
      item: `${SITE_URL}/guias/`,
    },
    { '@type': 'ListItem', position: 3, name, item: `${SITE_URL}${path}` },
  ],
})

function faqJsonLd(faq: GuideFaq[]) {
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: faq.map((f) => ({
      '@type': 'Question',
      name: f.question,
      acceptedAnswer: { '@type': 'Answer', text: f.answer },
    })),
  }
}

/**
 * Render one guide to a complete static HTML document. `gaId` is the GA4
 * measurement id; empty disables analytics and the cookie banner, as in the app.
 */
export function renderGuide(g: Guide, gaId = ''): string {
  const path = guidePath(g.slug)
  const article = {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: g.h1 ?? g.title,
    description: g.description,
    inLanguage: 'pt-BR',
    datePublished: g.published,
    dateModified: g.updated,
    image: `${SITE_URL}${guideOgImagePath(g.slug)}`,
    mainEntityOfPage: `${SITE_URL}${path}`,
    author: { '@type': 'Organization', name: 'Palpitae' },
    publisher: {
      '@type': 'Organization',
      name: 'Palpitae',
      logo: { '@type': 'ImageObject', url: `${SITE_URL}/apple-touch-icon.png` },
    },
  }
  const sections = g.sections
    .map((s) => {
      const paragraphs = s.body.map((p) => renderParagraph(p, s.inlineLinks)).join('\n')
      const list = s.items?.length
        ? `<ul>\n${s.items.map((item) => `<li>${escapeHtml(item)}</li>`).join('\n')}\n</ul>`
        : ''
      const table = s.table ? renderTable(s.table) : ''
      const figure = s.figure ? renderFigure(s.figure) : ''
      const link = s.link
        ? `<p><a href="${escapeHtml(s.link.href)}">${escapeHtml(s.link.label)}</a></p>`
        : ''
      return [`<h2>${escapeHtml(s.heading)}</h2>`, paragraphs, list, table, link, figure]
        .filter(Boolean)
        .join('\n')
    })
    .join('\n')
  const faqHtml = g.faq?.length
    ? `<section class="faq"><h2>Perguntas frequentes</h2>\n${g.faq
        .map((f) => `<h3>${escapeHtml(f.question)}</h3>\n<p>${escapeHtml(f.answer)}</p>`)
        .join('\n')}</section>`
    : ''
  const jsonLd: object[] = [breadcrumb(path, g.title), article]
  if (g.faq?.length) jsonLd.push(faqJsonLd(g.faq))
  const related = g.related?.length
    ? g.related
        .map((slug) => guides.find((o) => o.slug === slug))
        .filter((o): o is Guide => Boolean(o && o.slug !== g.slug))
    : guides.filter((o) => o.slug !== g.slug)
  const relatedHtml = related.length
    ? `<nav class="related" aria-label="Guias relacionados"><h2>Continue lendo</h2><ul class="rows">${related
        .map((o) => `<li><a href="${guidePath(o.slug)}"><span class="row-title">${escapeHtml(o.title)}</span></a></li>`)
        .join('')}</ul></nav>`
    : ''
  const cta = g.cta ?? DEFAULT_CTA
  const ctaButtons = (cta.buttons?.length
    ? cta.buttons
    : [{ label: cta.label, competitionSlug: g.competitionSlug }]
  ).map(
    (button) =>
      `<a class="btn" href="${escapeHtml(loginHref(`guia_${g.slug}`, button.competitionSlug ?? g.competitionSlug))}">${escapeHtml(button.label)}</a>`,
  )
  const ctaButtonsHtml =
    ctaButtons.length > 1 ? `<div class="btns">${ctaButtons.join('')}</div>` : ctaButtons[0]
  const ctaHtml = `<div class="cta">
        <strong>${escapeHtml(cta.heading)}</strong>
        <p>${escapeHtml(cta.text)}</p>
        ${ctaButtonsHtml}
      </div>`
  return `<!doctype html>
<html lang="pt-BR">
  <head>
${head(path, g.title, g.description, jsonLd, gaId, 'article', `${SITE_URL}${guideOgImagePath(g.slug)}`)}
  </head>
  <body>
    ${siteHeader(`guia_${g.slug}_header`, g.competitionSlug)}
    <div class="wrap">
      ${crumbs([['Início', '/'], ['Guias', '/guias/']], g.title)}
      <main>
        <article>
          <h1>${escapeHtml(g.h1 ?? g.title)}</h1>
          <p class="intro">${escapeHtml(g.intro)}</p>${g.cta ? `\n          ${ctaHtml}` : ''}
          ${sections}
          ${faqHtml}
        </article>
        ${ctaHtml}
        ${relatedHtml}
      </main>
      ${SITE_FOOTER}
    </div>
    ${consentBanner(gaId)}
  </body>
</html>
`
}

/** Render the /guias/ index that lists every guide. */
export function renderIndex(gaId = ''): string {
  const path = '/guias/'
  const title = 'Bolão de futebol: guias para organizar com amigos'
  const description =
    'Como fazer bolão de futebol online e grátis: regras de pontuação, Brasileirão, Copa do Mundo, bolão de empresa e dicas de palpite.'
  const jsonLd = [
    {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        {
          '@type': 'ListItem',
          position: 1,
          name: 'Início',
          item: `${SITE_URL}/`,
        },
        {
          '@type': 'ListItem',
          position: 2,
          name: 'Guias',
          item: `${SITE_URL}/guias/`,
        },
      ],
    },
  ]
  const items = guides
    .map(
      (g) =>
        `<li><a href="${guidePath(g.slug)}"><span class="row-title">${escapeHtml(g.title)}</span><span class="row-teaser">${escapeHtml(g.teaser)}</span></a></li>`,
    )
    .join('\n          ')
  return `<!doctype html>
<html lang="pt-BR">
  <head>
${head(path, title, description, jsonLd, gaId, 'website')}
  </head>
  <body>
    ${siteHeader('guias_header')}
    <div class="wrap">
      ${crumbs([['Início', '/']], 'Guias')}
      <main>
        <h1>${escapeHtml(title)}</h1>
        <p class="intro">Tudo o que você precisa para organizar e disputar bolões com os amigos.</p>
        <ul class="rows">
          ${items}
        </ul>
      </main>
      ${SITE_FOOTER}
    </div>
    ${consentBanner(gaId)}
  </body>
</html>
`
}

function longDate(iso: string): string {
  return new Date(`${iso}T12:00:00Z`).toLocaleDateString('pt-BR', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  })
}

/**
 * Página /privacidade. Usa o mesmo <style> e o mesmo script dos guias, então a
 * CSP de public/_headers não precisa de hash novo.
 */
export function renderPrivacy(gaId = ''): string {
  const p = privacyPolicy
  const jsonLd = [
    {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Início', item: `${SITE_URL}/` },
        { '@type': 'ListItem', position: 2, name: p.title, item: `${SITE_URL}${PRIVACY_PATH}` },
      ],
    },
  ]
  const sections = p.sections
    .map(
      (s) =>
        `<h2>${escapeHtml(s.heading)}</h2>\n${s.body.map((b) => `<p>${escapeHtml(b).replaceAll(CONTACT_EMAIL, `<!--email_off-->${CONTACT_EMAIL}<!--/email_off-->`)}</p>`).join('\n')}`,
    )
    .join('\n')
  return `<!doctype html>
<html lang="pt-BR">
  <head>
${head(PRIVACY_PATH, p.title, p.description, jsonLd, gaId, 'website')}
  </head>
  <body>
    ${siteHeader('privacidade_header')}
    <div class="wrap">
      ${crumbs([['Início', '/']], p.title)}
      <main>
        <article>
          <h1>${escapeHtml(p.title)}</h1>
          <p class="intro">${escapeHtml(p.intro)}</p>
          <p>Última atualização: ${longDate(p.updated)}.</p>
          ${sections}
        </article>
      </main>
      ${SITE_FOOTER}
    </div>
    ${consentBanner(gaId)}
  </body>
</html>
`
}

/**
 * Render /llms.txt (https://llmstxt.org): a Markdown summary of the site for
 * answer engines. The guide list comes from the catalog above, so a new guide
 * shows up here without touching this function. Text is PT-BR, like the site.
 */
export function renderLlmsTxt(): string {
  const guideLines = guides
    .map((g) => `- [${g.title}](${SITE_URL}${guidePath(g.slug)}): ${g.description}`)
    .join('\n')
  return `# Palpitae

> Palpitae é um app web gratuito de bolão de futebol entre amigos. Você cria um
> grupo privado, dá palpites de placar rodada a rodada e acompanha a
> classificação do grupo. Funciona no navegador do celular ou do computador,
> com login pela conta Google.

## Resumo

- O Palpitae é um app de bolão de futebol gratuito. Criar grupo, palpitar e ver a classificação não custa nada.
- O Palpitae não é casa de apostas. O app não recebe depósitos, não usa odds e não paga prêmios em dinheiro.
- Cada bolão é um grupo privado de até 50 pessoas, e só entra quem recebe o convite ou tem o pedido de entrada aprovado por quem criou o grupo.
- ${catalogFaqAnswer()} A Copa do Mundo 2026 terminou, e os grupos dela mostram a classificação final.
- A pontuação padrão dá 3 pontos pelo placar exato e 1 ponto pelo resultado, e quem cria o grupo pode mudar esses valores.

## Campeonatos

${groupCatalog()
  .flatMap((group) => group.names.map((name) => `- ${name} (${group.label}).`))
  .join('\n')}
- Copa do Mundo 2026, encerrada. Os grupos criados para ela continuam com a classificação final.

## Como funciona

- Crie um grupo privado e convide amigos por link ou código.
- Dê seus palpites de placar até o horário de início de cada jogo.
- Os resultados entram automaticamente e a classificação do grupo é recalculada a cada partida.
- No mata-mata vale o placar ao fim da prorrogação, sem os gols da disputa de pênaltis.
- Em fases de jogo único decididas nos pênaltis, quem palpitou empate escolhe o vencedor da disputa e ganha um bônus se acertar. O bônus vale 1 ponto por padrão e pode ser ajustado de 0 a 10.

## Guias

${guideLines}

## Links

- [Site oficial](${SITE_URL}/): página inicial com apresentação e perguntas frequentes.
- [Guias de bolão](${SITE_URL}/guias/): índice de todos os guias.
- [Política de privacidade](${SITE_URL}${PRIVACY_PATH}): dados tratados, terceiros, retenção, cookies e direitos pela LGPD.
- [Sitemap](${SITE_URL}/sitemap.xml): URLs públicas indexáveis.
- [robots.txt](${SITE_URL}/robots.txt): regras de rastreamento.

## Observações

- Páginas públicas indexáveis: \`/\` (página inicial), \`/guias/*\` (guias de bolão) e \`/privacidade\` (política de privacidade).
- As telas de grupos, palpites e painel exigem login e não são indexáveis.
- Idioma: português do Brasil (pt-BR).
`
}

export function render404(): string {
  return `<!doctype html>
<html lang="pt-BR">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Página não encontrada — Palpitae</title>
    <meta name="robots" content="noindex, follow" />
    <link rel="icon" type="image/svg+xml" href="/logo.svg" />
    <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
    <meta name="theme-color" media="(prefers-color-scheme: light)" content="${THEME_COLOR.light}" />
    <meta name="theme-color" media="(prefers-color-scheme: dark)" content="${THEME_COLOR.dark}" />
    <script>${THEME_BOOTSTRAP_SCRIPT}</script>
    <style>${PAGE_CSS}
.not-found{padding:56px 0 0}</style>
  </head>
  <body>
    ${siteHeader('404_header')}
    <div class="wrap">
      <main>
        <article class="not-found">
          <h1>Página não encontrada</h1>
          <p class="intro">A página que você procura não existe ou foi movida.</p>
          <p><a href="/">← Voltar ao início</a> &nbsp;·&nbsp; <a href="/guias/">Ver os guias</a></p>
        </article>
      </main>
      ${SITE_FOOTER}
    </div>
  </body>
</html>
`
}

function guideHtmlFor(reqUrl: string, gaId: string): string | null {
  const path = (reqUrl.split('?')[0] || '').replace(/\/+$/, '')
  if (path === '/guias') return renderIndex(gaId)
  if (path === PRIVACY_PATH) return renderPrivacy(gaId)
  const g = guides.find((g) => `/guias/${g.slug}` === path)
  return g ? renderGuide(g, gaId) : null
}

/**
 * Vite plugin: serve the guide pages during dev/preview AND emit them as static
 * files at build time.
 *
 * The dev/preview middleware matters: without it the Vite SPA fallback serves
 * index.html for /guias/*, the React router has no such route, and the visitor
 * lands on the login page. The middleware makes dev behave like production
 * (Cloudflare Pages serves the static /guias/<slug>/index.html files directly).
 */
export function guidesPlugin(): Plugin {
  let gaId = ''
  const middleware: Connect.NextHandleFunction = (req, res, next) => {
    if ((req.originalUrl ?? '').split('?')[0] === '/llms.txt') {
      res.setHeader('Content-Type', 'text/plain; charset=utf-8')
      res.end(renderLlmsTxt())
      return
    }
    const html = guideHtmlFor(req.originalUrl ?? '', gaId)
    if (html === null) return next()
    res.setHeader('Content-Type', 'text/html; charset=utf-8')
    res.end(html)
  }
  return {
    name: 'palpitae-guides',
    configResolved(config) {
      gaId = normalizeGaId(String(config.env.VITE_GA_MEASUREMENT_ID ?? ''), (msg) =>
        config.logger.warn(msg),
      )
    },
    configureServer(server) {
      server.middlewares.use(middleware)
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware)
    },
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'guias/index.html',
        source: renderIndex(gaId),
      })
      for (const g of guides) {
        this.emitFile({
          type: 'asset',
          fileName: `guias/${g.slug}/index.html`,
          source: renderGuide(g, gaId),
        })
      }
      this.emitFile({
        type: 'asset',
        fileName: `${PRIVACY_PATH.slice(1)}.html`,
        source: renderPrivacy(gaId),
      })
      this.emitFile({
        type: 'asset',
        fileName: 'llms.txt',
        source: renderLlmsTxt(),
      })
      this.emitFile({
        type: 'asset',
        fileName: '404.html',
        source: render404(),
      })
    },
  }
}

function gitLastModified(paths: string[], fallback: string): string {
  let latest = ''
  for (const p of paths) {
    try {
      const out = execSync(`git log -1 --format=%cs -- ${p}`, {
        stdio: ['ignore', 'pipe', 'ignore'],
      })
        .toString()
        .trim()
      if (out && out > latest) latest = out
    } catch {
      // git missing or path untracked — skip; fallback applies below
    }
  }
  return latest || fallback
}

/** All indexable public URLs, with lastmod, for the sitemap. */
export function sitemapUrls(): { loc: string; lastmod: string; priority: string }[] {
  const fallback = new Date().toISOString().slice(0, 10)
  return [
    {
      loc: `${SITE_URL}/`,
      lastmod: gitLastModified(['index.html', 'src/pages/LandingPage'], fallback),
      priority: '1.0',
    },
    {
      loc: `${SITE_URL}/guias/`,
      lastmod: gitLastModified(['build/guides.ts'], fallback),
      priority: '0.6',
    },
    ...guides.map((g) => ({
      loc: `${SITE_URL}${guidePath(g.slug)}`,
      lastmod: g.updated,
      priority: '0.7',
    })),
    {
      loc: `${SITE_URL}${PRIVACY_PATH}`,
      lastmod: privacyPolicy.updated,
      priority: '0.3',
    },
  ]
}

/** Vite plugin: emit sitemap.xml covering the landing, every guide and /privacidade. */
export function sitemapPlugin(): Plugin {
  return {
    name: 'palpitae-sitemap',
    apply: 'build',
    generateBundle() {
      const urls = sitemapUrls()
        .map(
          (u) =>
            `  <url>\n    <loc>${u.loc}</loc>\n    <lastmod>${u.lastmod}</lastmod>\n    <changefreq>monthly</changefreq>\n    <priority>${u.priority}</priority>\n  </url>`,
        )
        .join('\n')
      this.emitFile({
        type: 'asset',
        fileName: 'sitemap.xml',
        source: `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`,
      })
    },
  }
}
