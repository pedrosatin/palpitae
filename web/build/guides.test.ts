// @vitest-environment jsdom
import { afterEach, assert, beforeEach, describe, expect, it, vi } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { captureGuideOrigin } from '../src/analytics/guideOrigin'
import { LANDING_GUIDE_LINKS } from '../src/pages/LandingPage/guideLinks'
import { catalogFaqAnswer, COMPETITION_CATALOG } from '../src/pages/LandingPage/competitionCatalog'
import { normalizeGaId } from './analytics'
import {
  guides,
  guideOgImagePath,
  renderGuide,
  renderIndex,
  renderLlmsTxt,
  render404,
  renderPrivacy,
  sitemapUrls,
} from './guides'
import { PENDING_MARKER, privacyPolicy } from './privacy'
import { extractLocs, HOST, KEY, KEY_LOCATION } from '../scripts/indexnow.mjs'

const GA_ID = 'G-TEST123'
const CONSENT_KEY = 'palpitae:analytics-consent'

function expectOgImage(path: string) {
  const image = readFileSync(join(process.cwd(), 'public', path))
  assert.strictEqual(image.readUInt32BE(16), 1200, path)
  assert.strictEqual(image.readUInt32BE(20), 630, path)
  assert.isBelow(image.length, 300_000, path)
}

function jsonLdBlocks(html: string): Record<string, unknown>[] {
  return [...html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/g)].map(
    (m) => JSON.parse(m[1]) as Record<string, unknown>,
  )
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function loadPage(html: string) {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  document.head.innerHTML = doc.head.innerHTML
  document.body.innerHTML = doc.body.innerHTML
  for (const s of doc.querySelectorAll('script:not([type])')) {
    // eslint-disable-next-line no-new-func
    new Function(s.textContent ?? '')()
  }
}

function pngSize(path: string): { width: number; height: number } {
  const buf = readFileSync(path)
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) }
}

describe('guide catalog', () => {
  it('has unique slugs and an ISO date', () => {
    expect(new Set(guides.map((g) => g.slug)).size).toBe(guides.length)
    for (const g of guides) {
      expect(g.updated).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    }
  })

  const pages = [
    ...guides.map((guide) => ({ path: `/guias/${guide.slug}/`, html: renderGuide(guide) })),
    { path: '/guias/', html: renderIndex() },
  ]

  it.each(pages)('respeita o limite da descrição de $path', ({ html }) => {
    const document = new DOMParser().parseFromString(html, 'text/html')
    const description = document.querySelector('meta[name="description"]')?.getAttribute('content')
    expect(description?.length).toBeGreaterThanOrEqual(120)
    expect(description?.length).toBeLessThanOrEqual(155)
  })

  it.each(pages)(
    'respeita o limite do título final de $path',
    ({ html }) => {
      const { title } = new DOMParser().parseFromString(html, 'text/html')
      expect(title).toMatch(/ — Palpitae$/)
      expect(title.length).toBeLessThanOrEqual(60)
    },
  )

  it('aponta cada figura para PNG e WebP existentes, com width/height na proporção do arquivo', () => {
    const publicDir = join(process.cwd(), 'public')
    const figures = guides.flatMap((g) => g.sections.map((s) => s.figure).filter(Boolean))
    expect(figures.length).toBeGreaterThan(0)
    for (const figure of figures) {
      const pngRel = figure!.src.replace(/^\//, '')
      const webpRel = (figure!.webp ?? figure!.src.replace(/\.png$/i, '.webp')).replace(/^\//, '')
      const pngPath = join(publicDir, pngRel)
      const webpPath = join(publicDir, webpRel)
      assert.isTrue(existsSync(pngPath), pngPath)
      assert.isTrue(existsSync(webpPath), webpPath)
      expect(figure!.src.endsWith('.png')).toBe(true)
      expect(webpRel.endsWith('.webp')).toBe(true)
      const { width, height } = pngSize(pngPath)
      const fileRatio = width / height
      const declaredRatio = figure!.width / figure!.height
      expect(Math.abs(fileRatio - declaredRatio)).toBeLessThan(0.02)
    }
  })

  it('escapa aspas e tags no alt da figura', () => {
    const html = renderGuide({
      ...guides[0],
      sections: [
        {
          heading: 'Figura de teste',
          body: ['Parágrafo.'],
          figure: {
            src: '/screenshots/guias/criar-grupo-pontuacao.png',
            webp: '/screenshots/guias/criar-grupo-pontuacao.webp',
            alt: 'a"<b>',
            width: 100,
            height: 100,
          },
        },
      ],
    })
    expect(html).toContain('alt="a&quot;&lt;b&gt;"')
    expect(html).not.toContain('alt="a"<b>"')
  })

  it('renderiza os itens da seção como uma lista de texto escapado', () => {
    const html = renderGuide({
      ...guides[0],
      sections: [{ heading: 'Exemplos', body: ['Parágrafo.'], items: ['2 a 1 & <b>3 pontos</b>'] }],
    })
    expect(html).toContain(
      '<h2>Exemplos</h2>\n<p>Parágrafo.</p>\n<ul>\n<li>2 a 1 &amp; &lt;b&gt;3 pontos&lt;/b&gt;</li>\n</ul>',
    )
  })

  it('emits a valid FAQPage JSON-LD mirroring the visible FAQ', () => {
    const withFaq = guides.filter((g) => g.faq?.length)
    expect(withFaq.length).toBeGreaterThan(0)
    for (const g of withFaq) {
      const html = renderGuide(g)
      const faq = jsonLdBlocks(html).find((o) => o['@type'] === 'FAQPage')
      expect(faq).toBeDefined()
      const entities = faq!.mainEntity as {
        '@type': string
        name: string
        acceptedAnswer: { '@type': string; text: string }
      }[]
      expect(entities.length).toBe(g.faq!.length)
      expect(html).toContain('<h2>Perguntas frequentes</h2>')
      g.faq!.forEach((f, i) => {
        expect(entities[i]['@type']).toBe('Question')
        expect(entities[i].name).toBe(f.question)
        expect(entities[i].acceptedAnswer).toEqual({ '@type': 'Answer', text: f.answer })
        expect(html).toContain(`<h3>${escapeHtml(f.question)}</h3>`)
        expect(html).toContain(`<p>${escapeHtml(f.answer)}</p>`)
      })
    }
  })

  it('lists every guide on the /guias/ index', () => {
    const html = renderIndex()
    for (const g of guides) expect(html).toContain(`href="/guias/${g.slug}/"`)
  })
  it('separates published from updated, with published never after updated', () => {
    for (const g of guides) {
      expect(g.published).toMatch(/^\d{4}-\d{2}-\d{2}$/)
      assert.isTrue(g.published <= g.updated, g.slug)
    }
  })

  it('emits an Article with datePublished <= dateModified and an absolute image', () => {
    for (const g of guides) {
      const article = jsonLdBlocks(renderGuide(g)).find((o) => o['@type'] === 'Article')
      expect(article).toBeDefined()
      expect(article!.datePublished).toBe(g.published)
      expect(article!.dateModified).toBe(g.updated)
      expect((article!.datePublished as string) <= (article!.dateModified as string)).toBe(true)
      expect(article!.image).toBe(`https://palpitae.com.br/og/guias/${g.slug}-2026-12.png`)
      expectOgImage(guideOgImagePath(g.slug))
    }
  })
})

describe('guia do Brasileirão 2027', () => {
  const guide = guides.find((g) => g.slug === 'bolao-do-brasileirao')!
  const doc = new DOMParser().parseFromString(renderGuide(guide), 'text/html')
  const pageText = doc.body.textContent ?? ''

  it('fala em bolão do Brasileirão 2027 no título, no H1 e na descrição', () => {
    const term = /bolão do Brasileirão 2027/i
    expect(doc.title).toMatch(/^Bolão do Brasileirão 2027/)
    expect(doc.querySelector('h1')!.textContent).toMatch(term)
    expect(doc.querySelector('meta[name="description"]')!.getAttribute('content')).toMatch(term)
  })

  it('mantém URL e canonical', () => {
    expect(doc.querySelector('link[rel="canonical"]')!.getAttribute('href')).toBe(
      'https://palpitae.com.br/guias/bolao-do-brasileirao/',
    )
  })

  it('cita só as datas divulgadas pela CBF e liga para a tabela', () => {
    const months =
      'janeiro|fevereiro|março|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro'
    const dates = [...pageText.matchAll(new RegExp(`\\d{1,2}º? de (?:${months})`, 'g'))].map(
      (m) => m[0],
    )
    expect(new Set(dates)).toEqual(new Set(['28 de janeiro', '1º de dezembro']))
    expect(pageText).toContain('27 e 28 de janeiro de 2027')
    expect(doc.querySelector('a[href^="https://www.cbf.com.br/"]')).toBeTruthy()
  })

  it('lista os 10 jogos da 1ª rodada no HTML', () => {
    const heading = [...doc.querySelectorAll('h2')].find(
      (h2) => h2.textContent === 'Jogos da 1ª rodada do Brasileirão 2027',
    )!
    const list = heading.nextElementSibling!.nextElementSibling!
    expect(list.tagName).toBe('UL')
    expect(list.querySelectorAll('li')).toHaveLength(10)
  })

  it('leva os dois botões e o link do topo ao login com a origem do guia e a Série A 2027', () => {
    const competicao = 'competicao=campeonato-brasileiro-serie-a-2027'
    const hrefs = [...doc.querySelectorAll('a.btn')].map((a) => a.getAttribute('href'))
    expect(hrefs).toEqual([
      `/entrar?from=guia_bolao-do-brasileirao&${competicao}`,
      `/entrar?from=guia_bolao-do-brasileirao&${competicao}`,
    ])
    expect(doc.querySelector('a.navcta')!.getAttribute('href')).toBe(
      `/entrar?from=guia_bolao-do-brasileirao_header&${competicao}`,
    )
    expect(captureGuideOrigin(hrefs[0]!.split('?')[1])).toBe('guia_bolao-do-brasileirao')

    const html = renderGuide(guide)
    expect(html.match(/href="\/entrar\?[^"]*"/g)).toEqual([
      `href="/entrar?from=guia_bolao-do-brasileirao_header&amp;${competicao}"`,
      `href="/entrar?from=guia_bolao-do-brasileirao&amp;${competicao}"`,
      `href="/entrar?from=guia_bolao-do-brasileirao&amp;${competicao}"`,
    ])
  })

  it('não pede competição nos outros guias nem no índice', () => {
    const other = guides.find((g) => g.slug === 'o-que-e-bolao-de-futebol')!
    const html = renderGuide(other)
    expect(html).not.toContain('competicao')
    expect(html.match(/href="\/entrar\?[^"]*"/g)).toEqual([
      'href="/entrar?from=guia_o-que-e-bolao-de-futebol_header"',
      'href="/entrar?from=guia_o-que-e-bolao-de-futebol"',
    ])
    expect(renderIndex()).not.toContain('competicao')
    const withCompetition = new Set(['bolao-do-brasileirao', 'leve-sua-liga'])
    for (const g of guides.filter((g) => !withCompetition.has(g.slug))) {
      assert.notInclude(renderGuide(g), 'competicao', g.slug)
    }
  })

  it('diz que já dá para criar o grupo, sem prometer jogos carregados', () => {
    expect(guide.intro).toMatch(/^Já dá para criar o bolão/)
    expect(pageText).toContain('os jogos entram nele quando forem carregados')
    expect(pageText).toContain(catalogFaqAnswer())
    expect(renderGuide(guide)).not.toContain('Série A 2026')
    expect(renderGuide(guide)).not.toMatch(/(estiver|aparecer|entrar) na lista/)
  })

  it('preserva o conteúdo útil do guia anterior', () => {
    for (const excerpt of [
      '20 times e 380 jogos',
      'premiam consistência',
      'entre sexta e segunda',
      'lembrete antes da rodada',
      'melhor do returno',
      'Quantos jogos tem o Brasileirão Série A?',
      'O que acontece com jogo adiado no bolão?',
    ]) {
      expect(pageText).toContain(excerpt)
    }
  })

  it('mostra o fluxo real com capturas, pontuação e aviso de que não envolve dinheiro', () => {
    for (const excerpt of [
      'Chamar a galera no WhatsApp',
      'Clássico',
      'Só placar exato',
      'Só vencedor',
      'Personalizado',
      'Oculto até o jogo começar',
      'Sempre visível',
      'palpitae.bet',
      'sem depósito, Pix, odds ou prêmio em dinheiro',
    ]) {
      expect(pageText).toContain(excerpt)
    }
    const figures = [...doc.querySelectorAll('figure.shot')]
    expect(figures.length).toBeGreaterThanOrEqual(3)
    expect(doc.querySelector('img[src="/screenshots/guias/criar-grupo-pontuacao.png"]')).toBeTruthy()
    expect(doc.querySelector('source[srcset="/screenshots/guias/whatsapp-convite.webp"]')).toBeTruthy()
    expect(
      pageText.includes('O bolão do Brasileirão no Palpitae envolve dinheiro ou é casa de apostas?'),
    ).toBe(true)
  })

  it('não altera o botão dos guias sem texto próprio', () => {
    const other = new DOMParser().parseFromString(renderGuide(guides[0]), 'text/html')
    const buttons = [...other.querySelectorAll('a.btn')]
    expect(buttons).toHaveLength(1)
    expect(buttons[0].textContent).toBe('Criar meu bolão grátis')
  })
})

describe('guia leve sua liga', () => {
  const guide = guides.find((g) => g.slug === 'leve-sua-liga')!
  const doc = new DOMParser().parseFromString(renderGuide(guide), 'text/html')
  const pageText = doc.body.textContent ?? ''
  const html = renderGuide(guide)

  it('mantém URL, título e h1 sem a marca Cartola', () => {
    expect(guide.slug).toBe('leve-sua-liga')
    expect(doc.title).toMatch(/Leve sua liga de amigos para o Palpitaê/)
    expect(doc.querySelector('h1')!.textContent).toBe('Leve sua liga de amigos para o Palpitaê')
    expect(doc.querySelector('link[rel="canonical"]')!.getAttribute('href')).toBe(
      'https://palpitae.com.br/guias/leve-sua-liga/',
    )
    expect(doc.title.toLowerCase()).not.toContain('cartola')
    expect(doc.querySelector('h1')!.textContent!.toLowerCase()).not.toContain('cartola')
  })

  it('cita o Cartola só no texto explicativo e no FAQ', () => {
    expect(pageText).toContain('O Cartola acabou, e agora?')
    expect(pageText).toMatch(/temporada 2026 é a última/)
    expect(pageText).toMatch(/bolão de placar exato/)
    expect(pageText).toMatch(/não tem escalação de jogadores/)
    expect(pageText.toLowerCase()).not.toMatch(/\bapostar\b/)
    expect(pageText.toLowerCase()).not.toContain('odds')
    expect(pageText.toLowerCase()).not.toContain('banca')
  })

  it('leva as CTAs ao login com origem do guia e competições distintas', () => {
    const from = 'guia_leve-sua-liga'
    const header = doc.querySelector('a.navcta')!.getAttribute('href')
    expect(header).toBe(
      `/entrar?from=${from}_header&competicao=campeonato-brasileiro-serie-a-2027`,
    )
    expect(captureGuideOrigin(header!.split('?')[1])).toBe(`${from}_header`)

    const buttons = [...doc.querySelectorAll('a.btn')]
    expect(buttons.map((a) => a.textContent)).toEqual([
      'Reservar Brasileirão 2027',
      'Jogar a Premier League agora',
      'Jogar a Liga dos Campeões agora',
      'Reservar Brasileirão 2027',
      'Jogar a Premier League agora',
      'Jogar a Liga dos Campeões agora',
    ])
    expect(buttons.map((a) => a.getAttribute('href'))).toEqual([
      `/entrar?from=${from}&competicao=campeonato-brasileiro-serie-a-2027`,
      `/entrar?from=${from}&competicao=premier-league-2026`,
      `/entrar?from=${from}&competicao=uefa-champions-league-2026`,
      `/entrar?from=${from}&competicao=campeonato-brasileiro-serie-a-2027`,
      `/entrar?from=${from}&competicao=premier-league-2026`,
      `/entrar?from=${from}&competicao=uefa-champions-league-2026`,
    ])
    expect(captureGuideOrigin(buttons[0]!.getAttribute('href')!.split('?')[1])).toBe(from)
    expect(html).toContain(`from=${from}&amp;competicao=campeonato-brasileiro-serie-a-2027`)
  })

  it('só oferece para jogar agora campeonato do catálogo', () => {
    const offered = COMPETITION_CATALOG.map((c) => c.slug)
    const now = guide.cta!.buttons!.filter((button) => button.label.startsWith('Jogar'))
    expect(now.length).toBeGreaterThan(0)
    for (const button of now) expect(offered).toContain(button.competitionSlug)
    expect(html).not.toContain('Copa do Brasil')
    expect(html).not.toContain('Série A 2026')
  })

  it('oferece a reserva da Série A 2027 sem condição de espera', () => {
    expect(guide.description).toContain('Reserve já o grupo do Brasileirão 2027')
    expect(pageText).toContain('já dá para reservar o grupo da Série A 2027')
    expect(html).not.toMatch(/(estiver|aparecer|entrar) na lista/)
  })

  it('compara os costumes da liga com os recursos do grupo', () => {
    const heading = [...doc.querySelectorAll('h2')].find(
      (h2) => h2.textContent === 'O que o bolão da sua liga tinha e como fica aqui',
    )!
    let element = heading.nextElementSibling
    while (element && element.tagName !== 'UL' && element.tagName !== 'H2') {
      element = element.nextElementSibling
    }
    expect(element?.tagName).toBe('UL')
    const list = element!.textContent!
    for (const feature of [/provisórios/, /turno/, /mês/, /dobro/, /lanterna/]) {
      expect(list).toMatch(feature)
    }
  })

  it('aparece no índice e no sitemap', () => {
    expect(renderIndex()).toContain('href="/guias/leve-sua-liga/"')
    expect(sitemapUrls().some((u) => u.loc === 'https://palpitae.com.br/guias/leve-sua-liga/')).toBe(
      true,
    )
  })
})

describe('guia bolão de empresa', () => {
  const guide = guides.find((g) => g.slug === 'bolao-de-empresa')!
  const pageText = new DOMParser().parseFromString(renderGuide(guide), 'text/html').body
    .textContent ?? ''

  it('explica entrada no meio da temporada com pontuação inicial real', () => {
    expect(pageText).toContain('Dá para entrar no meio da temporada')
    expect(pageText).toMatch(/0 pontos no que já passou/)
    expect(pageText).toMatch(/rodadas ainda abertas/)
  })

  it('nega importação de planilha e distingue a importação entre grupos', () => {
    expect(pageText).toMatch(/não importa planilha/i)
    expect(pageText).toMatch(/importação disponível é só entre grupos do próprio Palpitae/)
    expect(pageText).not.toMatch(/John Doe/)
    expect(pageText).not.toMatch(/Copa 2026/)
  })
})

describe('llms.txt', () => {
  it('lists every guide as a Markdown link with absolute URL and summary', () => {
    const txt = renderLlmsTxt()
    for (const g of guides) {
      expect(txt).toContain(
        `- [${g.title}](https://palpitae.com.br/guias/${g.slug}/): ${g.description}`,
      )
    }
  })

  it('states what Palpitae is and is not', () => {
    const txt = renderLlmsTxt()
    expect(txt).toContain('gratuito')
    expect(txt).toContain('não é casa de apostas')
    expect(txt).toContain('grupo privado')
    expect(txt).toContain(catalogFaqAnswer())
    expect(txt).not.toMatch(/maio|dezembro/i)
  })

  it('lista na seção Campeonatos só os do catálogo, fora a Copa encerrada', () => {
    const section = renderLlmsTxt().split('## Campeonatos')[1].split('\n## ')[0]
    const listed = section
      .split('\n')
      .filter((line) => line.startsWith('- ') && !/Copa do Mundo 2026, encerrada/.test(line))
      .map((line) => line.replace(/^- /, '').replace(/ \(.*\)\.$/, ''))
    expect(listed.sort()).toEqual(COMPETITION_CATALOG.map((c) => c.name).sort())
  })
})

describe('landing guide links', () => {
  it('points only to guides that exist in the catalog', () => {
    const slugs = new Set(guides.map((g) => g.slug))
    expect(LANDING_GUIDE_LINKS.length).toBeGreaterThanOrEqual(3)
    for (const link of LANDING_GUIDE_LINKS) assert.isTrue(slugs.has(link.slug), link.slug)
  })

  it('lists every catalog guide on the landing', () => {
    expect(LANDING_GUIDE_LINKS.map((l) => l.slug).sort()).toEqual(guides.map((g) => g.slug).sort())
  })
})

describe('prévias de link', () => {
  const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8')

  it('serve a imagem nova na home, nas páginas estáticas e no convite', () => {
    const home = 'https://palpitae.com.br/og-home-2026-12.png'
    const index = read('index.html')
    expect(index).toContain(`<meta property="og:image" content="${home}" />`)
    expect(index).toContain(`<meta name="twitter:image" content="${home}" />`)
    expect(renderIndex()).toContain(`<meta property="og:image" content="${home}" />`)
    expect(read('functions/convite/[code].ts')).toContain('/og-convite-2026-12.png')
    expectOgImage('og-home-2026-12.png')
    expectOgImage('og-convite-2026-12.png')
  })

  it('não deixa os arquivos do visual antigo em public/', () => {
    const old = ['og-image.png', 'og-image-brasileirao-2026.png', 'og-convite.png', 'og-convite.svg']
    const guideFiles = guides.flatMap((g) => [`og/guias/${g.slug}.png`, `og/guias/${g.slug}.svg`])
    for (const path of [...old, ...guideFiles]) {
      assert.isFalse(existsSync(join(process.cwd(), 'public', path)), path)
    }
  })
})

describe('guide social meta', () => {
  it('emits Twitter Cards and article og:type on guide pages', () => {
    const html = renderGuide(guides[0])
    expect(html).toContain('<meta name="twitter:card" content="summary_large_image" />')
    expect(html).toContain(`<meta name="twitter:title" content="${escapeHtml(guides[0].title)}" />`)
    expect(html).toContain(
      `<meta name="twitter:image" content="https://palpitae.com.br/og/guias/${guides[0].slug}-2026-12.png" />`,
    )
    expect(html).toContain('<meta property="og:type" content="article" />')
  })

  it('declares theme-color per system theme so the bar matches without JavaScript', () => {
    for (const html of [renderGuide(guides[0]), renderIndex(), renderPrivacy()]) {
      expect(html).toContain(
        '<meta name="theme-color" media="(prefers-color-scheme: light)" content="#0d0d0d" />',
      )
      expect(html).toContain(
        '<meta name="theme-color" media="(prefers-color-scheme: dark)" content="#111412" />',
      )
    }
  })

  it('describes the preview image with the guide title, and the site image elsewhere', () => {
    expect(renderGuide(guides[0])).toContain(
      `<meta property="og:image:alt" content="${escapeHtml(guides[0].title)}" />`,
    )
    expect(renderIndex()).toContain(
      '<meta property="og:image:alt" content="Palpitae | Bolão de futebol online grátis com os amigos" />',
    )
  })

  it('uses website og:type on the /guias/ index', () => {
    const html = renderIndex()
    expect(html).toContain('<meta property="og:type" content="website" />')
    expect(html).toContain('<meta name="twitter:card" content="summary_large_image" />')
  })

  it('declares screenshots on the WebApplication schema', () => {
    const html = readFileSync(join(process.cwd(), 'index.html'), 'utf8')
    const blocks = [
      ...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g),
    ].map((m) => JSON.parse(m[1]) as Record<string, unknown>)
    const app = blocks.find((o) => o['@type'] === 'WebApplication')
    expect(app).toBeDefined()
    expect(app!.screenshot).toEqual([
      'https://palpitae.com.br/screenshots/grupos.webp',
      'https://palpitae.com.br/screenshots/palpites.webp',
      'https://palpitae.com.br/screenshots/chaveamento.webp',
    ])
  })
})

describe('Copa do Mundo 2026 no passado', () => {
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')
  const catalogText = guides
    .flatMap((g) => [
      g.title,
      g.teaser,
      g.description,
      g.intro,
      ...g.sections.flatMap((s) => [s.heading, ...s.body, ...(s.items ?? [])]),
      ...(g.faq ?? []).flatMap((f) => [f.question, f.answer]),
    ])
    .join('\n')
  const sources: [string, string][] = [
    ['guides catalog', catalogText],
    ['llms.txt', renderLlmsTxt()],
    ['index.html', read('../index.html')],
    ['LandingPage.tsx', read('../src/pages/LandingPage/LandingPage.tsx')],
    ['site.webmanifest', read('../public/site.webmanifest')],
  ]

  it.each(sources)('%s não trata a Copa 2026 como atual', (_name, text) => {
    const sentences = text.split(/(?<=[.!?])\s+|\n/)
    for (const sentence of sentences) {
      if (/Copa( do Mundo)? 2026/.test(sentence)) {
        assert.match(sentence, /terminou|encerrad/, sentence)
      }
      assert.notMatch(sentence, /(Palpitae|app)\b[^.]*\b(cobre|suporta|tem)\b[^.]*Copa/i, sentence)
      assert.notMatch(sentence, /Copa[^.]*(disponíve(l|is)|em andamento)/i, sentence)
    }
  })
})

describe('IndexNow', () => {
  it('publishes the key file with the key as its only content', () => {
    expect(KEY).toMatch(/^[0-9a-f]{32}$/)
    const keyFile = `../public/${KEY}.txt`
    expect(readFileSync(new URL(keyFile, import.meta.url), 'utf8').trim()).toBe(KEY)
    expect(KEY_LOCATION).toBe(`https://${HOST}/${KEY}.txt`)
  })

  it('extracts unique same-host <loc> URLs from the sitemap', () => {
    const xml = `<urlset>
      <url><loc>https://palpitae.com.br/</loc></url>
      <url><loc> https://palpitae.com.br/guias/ </loc></url>
      <url><loc>https://palpitae.com.br/</loc></url>
      <url><loc>https://outro.example/</loc></url>
    </urlset>`
    expect(extractLocs(xml)).toEqual(['https://palpitae.com.br/', 'https://palpitae.com.br/guias/'])
  })
})

describe('guide analytics (Consent Mode v2)', () => {
  beforeEach(() => {
    localStorage.clear()
    // @ts-expect-error reset globals between page loads
    delete window.dataLayer
    // @ts-expect-error reset globals between page loads
    delete window.gtag
  })
  afterEach(() => localStorage.clear())

  it('reabre pelo botão e fecha com Esc sem alterar o consentimento', () => {
    localStorage.setItem(CONSENT_KEY, 'granted')
    loadPage(renderGuide(guides[0], GA_ID))
    const button = document.getElementById('cookie-preferences') as HTMLButtonElement
    button.click()
    expect(button.getAttribute('aria-expanded')).toBe('true')
    document
      .querySelector('#cookie-consent .reject')!
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    expect(document.getElementById('cookie-consent')!.hidden).toBe(true)
    expect(button.getAttribute('aria-expanded')).toBe('false')
    expect(document.activeElement).toBe(button)
    expect(localStorage.getItem(CONSENT_KEY)).toBe('granted')
  })

  it('remove os cookies do GA quando a pessoa revoga no guia', () => {
    document.cookie = '_ga=GA1.1.123.456; path=/'
    document.cookie = '_ga_TEST123=GS2.1.123; path=/'
    localStorage.setItem(CONSENT_KEY, 'granted')
    loadPage(renderGuide(guides[0], GA_ID))
    ;(document.getElementById('cookie-preferences') as HTMLButtonElement).click()
    ;(document.querySelector('#cookie-consent .reject') as HTMLButtonElement).click()
    expect(document.cookie).not.toMatch(/(?:^|; )_ga(?:_TEST123)?=/)
  })

  it('emits no GA script and no banner without a measurement id', () => {
    const html = renderGuide(guides[0])
    expect(html).not.toContain('googletagmanager')
    expect(html).not.toContain('cookie-consent')
  })

  it('emits nothing for a malformed or malicious measurement id', () => {
    for (const id of ["G-X';alert(1)//", 'UA-12345-1', 'g-test123', 'G-TEST123 ']) {
      const html = renderGuide(guides[0], id)
      expect(html).not.toContain('googletagmanager')
      expect(html).not.toContain('cookie-consent')
      expect(html).not.toContain('alert(1)')
      expect(renderIndex(id)).not.toContain('googletagmanager')
    }
  })

  it('normalizes the env id: trims it and warns when it is not a GA4 id', () => {
    const warn = vi.fn()
    expect(normalizeGaId('  G-TEST123\n', warn)).toBe('G-TEST123')
    expect(normalizeGaId('', warn)).toBe('')
    expect(normalizeGaId('   ', warn)).toBe('')
    expect(warn).not.toHaveBeenCalled()
    expect(normalizeGaId("G-X';alert(1)//", warn)).toBe('')
    expect(warn).toHaveBeenCalledOnce()
  })

  it('sublinha o link da política de privacidade no aviso de cookies', () => {
    loadPage(renderGuide(guides[0], GA_ID))
    const css = [...document.querySelectorAll('style')]
      .map((s) => s.textContent)
      .join('\n')
    expect(css).toContain('.consent p a{text-decoration:underline')
    expect(css).toContain('.consent p a:focus-visible{outline:2px solid var(--color-focus)')
  })

  it('sublinha o link da política de privacidade no CSS do aviso do app', () => {
    const css = readFileSync(
      join(process.cwd(), 'src/components/CookieConsent/CookieConsent.module.css'),
      'utf8',
    )
    expect(css).toMatch(/\.text a\s*\{[^}]*text-decoration:\s*underline/)
  })

  it('registers the denied consent default before js/config, then shows the banner', () => {
    loadPage(renderGuide(guides[0], GA_ID))
    const calls = window.dataLayer.map((a) => Array.from(a as ArrayLike<unknown>))
    expect(calls[0]).toEqual([
      'consent',
      'default',
      {
        ad_storage: 'denied',
        ad_user_data: 'denied',
        ad_personalization: 'denied',
        analytics_storage: 'denied',
      },
    ])
    expect(calls.map((c) => c[0])).toEqual(['consent', 'js', 'config'])
    expect(calls[2]).toEqual(['config', GA_ID])
    expect(document.getElementById('cookie-consent')!.hidden).toBe(false)
  })

  it('accepting persists "granted" with the app key and updates consent', () => {
    loadPage(renderIndex(GA_ID))
    const banner = document.getElementById('cookie-consent')!
    ;(banner.querySelector('.accept') as HTMLButtonElement).click()
    expect(localStorage.getItem(CONSENT_KEY)).toBe('granted')
    expect(banner.hidden).toBe(true)
    const last = Array.from(window.dataLayer.at(-1) as ArrayLike<unknown>)
    expect(last).toEqual(['consent', 'update', { analytics_storage: 'granted' }])
  })

  it('rejecting stores a timestamped denial, like the app', () => {
    loadPage(renderGuide(guides[0], GA_ID))
    ;(document.querySelector('#cookie-consent .reject') as HTMLButtonElement).click()
    expect(localStorage.getItem(CONSENT_KEY)).toMatch(/^denied:\d+$/)
  })

  it('publishes the space the banner takes and releases it once dismissed', () => {
    const rect = vi
      .spyOn(Element.prototype, 'getBoundingClientRect')
      .mockReturnValue({ height: 120 } as DOMRect)
    loadPage(renderGuide(guides[0], GA_ID))
    const root = document.documentElement.style
    expect(root.getPropertyValue('--consent-banner-height')).toBe('120px')
    ;(document.querySelector('#cookie-consent .reject') as HTMLButtonElement).click()
    expect(root.getPropertyValue('--consent-banner-height')).toBe('')
    rect.mockRestore()
  })

  it('restores a stored grant right after the default and keeps the banner hidden', () => {
    localStorage.setItem(CONSENT_KEY, 'granted')
    loadPage(renderGuide(guides[0], GA_ID))
    const calls = window.dataLayer.map((a) => Array.from(a as ArrayLike<unknown>))
    expect(calls[1]).toEqual(['consent', 'update', { analytics_storage: 'granted' }])
    expect(document.getElementById('cookie-consent')!.hidden).toBe(true)
  })

  it('shows the banner again once a denial is older than 30 days', () => {
    localStorage.setItem(CONSENT_KEY, `denied:${Date.now() - 31 * 24 * 60 * 60 * 1000}`)
    loadPage(renderGuide(guides[0], GA_ID))
    expect(document.getElementById('cookie-consent')!.hidden).toBe(false)
    expect(localStorage.getItem(CONSENT_KEY)).toBeNull()
  })
  it('keeps the banner hidden for the legacy plain "denied" value', () => {
    localStorage.setItem(CONSENT_KEY, 'denied')
    loadPage(renderGuide(guides[0], GA_ID))
    expect(document.getElementById('cookie-consent')!.hidden).toBe(true)
    expect(localStorage.getItem(CONSENT_KEY)).toBe('denied')
  })

  it('keeps the banner hidden while a denial is younger than 30 days', () => {
    const value = `denied:${Date.now() - 29 * 24 * 60 * 60 * 1000}`
    localStorage.setItem(CONSENT_KEY, value)
    loadPage(renderGuide(guides[0], GA_ID))
    expect(document.getElementById('cookie-consent')!.hidden).toBe(true)
    expect(localStorage.getItem(CONSENT_KEY)).toBe(value)
  })

  it('shows the banner without throwing when localStorage is unavailable', () => {
    const get = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('SecurityError')
    })
    const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('SecurityError')
    })
    try {
      expect(() => loadPage(renderGuide(guides[0], GA_ID))).not.toThrow()
      const banner = document.getElementById('cookie-consent')!
      expect(banner.hidden).toBe(false)
      expect(() => (banner.querySelector('.accept') as HTMLButtonElement).click()).not.toThrow()
      expect(banner.hidden).toBe(true)
    } finally {
      get.mockRestore()
      set.mockRestore()
    }
  })
})

describe('página de privacidade', () => {
  const html = renderPrivacy()
  const doc = new DOMParser().parseFromString(html, 'text/html')

  it('sai com canonical, título, descrição e indexável', () => {
    expect(doc.querySelector('link[rel="canonical"]')!.getAttribute('href')).toBe(
      'https://palpitae.com.br/privacidade',
    )
    expect(doc.querySelector('h1')!.textContent).toBe('Política de privacidade')
    expect(doc.title).toBe('Política de privacidade — Palpitae')
    expect(doc.querySelector('meta[name="robots"]')!.getAttribute('content')).toBe('index, follow')
    const description = doc.querySelector('meta[name="description"]')!.getAttribute('content')!
    expect(description.length).toBeGreaterThanOrEqual(120)
    expect(description.length).toBeLessThanOrEqual(175)
  })

  it('traz as seções previstas', () => {
    const headings = [...doc.querySelectorAll('h2')].map((h) => h.textContent)
    expect(headings).toEqual(
      expect.arrayContaining([
        'Responsável e contato',
        'Dados da conta',
        'Dados de uso e medição',
        'Lembretes por e-mail e descadastro',
        'Compartilhamento com terceiros',
        'Retenção',
        'Cookies e escolhas de medição',
        'Seus direitos e como exercê-los',
      ]),
    )
  })

  it('entra no sitemap com a data do texto', () => {
    expect(sitemapUrls()).toContainEqual(
      expect.objectContaining({
        loc: 'https://palpitae.com.br/privacidade',
        lastmod: privacyPolicy.updated,
      }),
    )
  })

  it('usa o mesmo <style> dos guias, já liberado por hash na CSP', () => {
    const style = (page: string) => page.match(/<style>([\s\S]*?)<\/style>/)![1]
    expect(style(html)).toBe(style(renderGuide(guides[0])))
  })

  it('aparece no rodapé dos guias, do índice e da própria página', () => {
    for (const page of [renderGuide(guides[0]), renderIndex(), html]) {
      const footer = new DOMParser()
        .parseFromString(page, 'text/html')
        .querySelector('footer.site')!
      const link = [...footer.querySelectorAll('a')].find(
        (a) => a.textContent === 'Política de privacidade',
      )
      expect(link?.getAttribute('href')).toBe('/privacidade')
    }
  })

  it('mostra o crédito do autor no rodapé das páginas estáticas', () => {
    for (const page of [renderGuide(guides[0]), renderIndex(), html, render404()]) {
      const footer = new DOMParser()
        .parseFromString(page, 'text/html')
        .querySelector('footer.site')!
      const link = [...footer.querySelectorAll('a')].find(
        (a) => a.textContent === 'Feito por Pedro Satin',
      )
      expect(link?.getAttribute('href')).toBe('https://pedrosatin.com')
      expect(link?.previousElementSibling?.tagName).toBe('BR')
      const contact = [...footer.querySelectorAll('a')].find(
        (a) => a.textContent === 'privacidade@palpitae.com.br',
      )
      expect(contact?.getAttribute('href')).toBe('mailto:privacidade@palpitae.com.br')
      expect(footer.textContent).toContain('Contato: privacidade@palpitae.com.br')
    }
  })

  it('aparece no aviso de cookies dos guias sem mudar os botões', () => {
    const page = new DOMParser().parseFromString(renderGuide(guides[0], GA_ID), 'text/html')
    const banner = page.getElementById('cookie-consent')!
    expect(banner.querySelector('a')!.getAttribute('href')).toBe('/privacidade')
    expect([...banner.querySelectorAll('button')].map((b) => b.textContent)).toEqual([
      'Recusar',
      'Aceitar',
    ])
  })

  it('aparece no llms.txt', () => {
    expect(renderLlmsTxt()).toContain(
      '- [Política de privacidade](https://palpitae.com.br/privacidade):',
    )
  })

  it('não publica marcador "A CONFIRMAR"', () => {
    expect(doc.body.textContent).not.toMatch(PENDING_MARKER)
    const head = [
      doc.title,
      ...[...doc.querySelectorAll('meta[content]')].map((m) => m.getAttribute('content')),
      ...[...doc.querySelectorAll('script[type="application/ld+json"]')].map((s) => s.textContent),
    ].join('\n')
    expect(head).not.toMatch(PENDING_MARKER)
  })
})

describe('marco <main> nas páginas geradas', () => {
  const pages: [string, string][] = [
    ['/guias/', renderIndex(GA_ID)],
    ...guides.map((g): [string, string] => [`/guias/${g.slug}/`, renderGuide(g, GA_ID)]),
    ['/privacidade', renderPrivacy(GA_ID)],
    ['404', render404()],
  ]

  it.each(pages)('%s tem um único <main> com o conteúdo e sem cabeçalho, trilha e rodapé', (_path, html) => {
    const doc = new DOMParser().parseFromString(html, 'text/html')
    const mains = doc.querySelectorAll('main')
    expect(mains).toHaveLength(1)
    const main = mains[0]!
    expect(main.querySelector('h1')).not.toBeNull()
    expect(doc.querySelectorAll('h1')).toHaveLength(1)
    for (const selector of ['header.site', 'nav.crumbs', 'footer.site', '#cookie-consent']) {
      assert.isNull(main.querySelector(selector), selector)
    }
    expect(doc.querySelector('header.site')).not.toBeNull()
    expect(doc.querySelector('footer.site')).not.toBeNull()
  })

  it('põe os dois CTAs e os guias relacionados dentro do <main> do guia', () => {
    const doc = new DOMParser().parseFromString(renderGuide(guides[0]), 'text/html')
    const main = doc.querySelector('main')!
    expect(main.querySelector('nav.related')).not.toBeNull()
    expect(main.querySelectorAll('.cta')).toHaveLength(doc.querySelectorAll('.cta').length)
  })
})

describe('acabamento das páginas estáticas', () => {
  const parse = (html: string) => new DOMParser().parseFromString(html, 'text/html')
  const pages: [string, string][] = [
    ['/guias/', renderIndex(GA_ID)],
    ...guides.map((g): [string, string] => [`/guias/${g.slug}/`, renderGuide(g, GA_ID)]),
    ['/privacidade', renderPrivacy(GA_ID)],
    ['404', render404()],
  ]

  it('abre cada cartão de /guias/ pelo assunto, sem “clique aqui”', () => {
    const teasers = [...parse(renderIndex()).querySelectorAll('ul.rows .row-teaser')].map(
      (el) => el.textContent ?? '',
    )
    expect(teasers).toHaveLength(guides.length)
    for (const teaser of teasers) {
      expect(teaser).not.toMatch(/clique|clicar/i)
      expect(teaser).toMatch(/^[A-ZÁÉÍÓÚ]/)
    }
  })

  it('fala em disputar palpites, nunca em apostar palpites', () => {
    const texts = [...pages.map(([, html]) => html), renderLlmsTxt()]
    for (const text of texts) expect(text).not.toMatch(/apost\w* (?:de |os |nos )?palpites?/i)
    const first = guides.find((g) => g.slug === 'o-que-e-bolao-de-futebol')!
    expect(first.teaser).toContain('disputar palpites')
  })

  it.each(pages)('%s leva ao login pelo botão “Entrar”, como o topo da SPA', (_path, html) => {
    const header = parse(html).querySelector('header.site')!
    const ctas = header.querySelectorAll('a.navcta')
    expect(ctas).toHaveLength(1)
    expect(ctas[0]!.textContent).toBe('Entrar')
    expect(ctas[0]!.getAttribute('href')).toMatch(/^\/entrar\?from=\w/)
    expect(html).not.toContain('Criar bolão</a></header>')
  })

  it.each(pages)('%s declara a paleta de variables.css e não escreve cor fora dos tokens', (_path, html) => {
    const css = parse(html).querySelector('style')!.textContent ?? ''
    const sheet = readFileSync(join(process.cwd(), 'src/styles/variables.css'), 'utf8')
    for (const selector of [':root', ':root[data-theme="light"]']) {
      const source = sheet.slice(sheet.indexOf(`\n${selector} {`)).split('\n}')[0]!
      const start = css.indexOf(`${selector}{`)
      const block = css.slice(start + selector.length + 1, css.indexOf('}', start))
      const declarations = block.split(';').filter(Boolean)
      expect(declarations.length).toBeGreaterThan(10)
      for (const declaration of declarations) {
        const [name, value] = declaration.split(/:\s*(.*)/s)
        expect(source).toContain(`${name}: ${value!.trim()};`)
      }
    }
    const rules = css
      .replace(/:root(\[data-theme="light"\])?\{[^}]*\}/g, '')
      .replace(/@media \(prefers-color-scheme: light\)\{:root:not\(\[data-theme\]\)\{[^}]*\}\}/g, '')
    expect(rules).not.toMatch(/#[0-9a-f]{3,8}\b(?![\w-]*\s*\{)|\b(?:rgba?|hsla?)\(/i)
    const used = [...rules.matchAll(/var\((--(?:color|shadow)-[\w-]+)\)/g)].map(([, name]) => name!)
    for (const name of used) assert.include(css, `${name}:`, name)
  })

  it('reserva a altura das capturas antes de a imagem carregar', () => {
    const css = parse(renderIndex()).querySelector('style')!.textContent ?? ''
    const rule = css.match(/figure\.shot img\{([^}]*)\}/)![1]
    expect(rule).toContain('width:100%')
    expect(rule).toContain('height:auto')
    expect(rule).not.toContain('width:auto')
  })

  it('dá ao botão do topo alvo de 44 px, cor de botão primário e foco visível', () => {
    const css = parse(renderIndex()).querySelector('style')!.textContent ?? ''
    const rule = css.match(/header\.site \.navcta\{([^}]*)\}/)![1]
    expect(rule).toContain('min-height:44px')
    expect(rule).toContain('background:var(--color-action)')
    expect(rule).toContain('color:var(--color-on-action)')
    expect(rule).toContain('border-radius:.5rem')
    expect(css).toMatch(/header\.site a:focus-visible[^{]*\{outline:2px solid var\(--color-bar-accent\)/)
  })

  it.each(pages.filter(([path]) => path !== '404'))(
    '%s tem trilha com nome acessível e o item atual marcado',
    (_path, html) => {
      const doc = parse(html)
      const nav = doc.querySelector('nav.crumbs')!
      expect(nav.getAttribute('aria-label')).toBe('Trilha de navegação')
      const current = nav.querySelectorAll('[aria-current]')
      expect(current).toHaveLength(1)
      expect(current[0]!.getAttribute('aria-current')).toBe('page')
      expect(current[0]!.tagName).toBe('SPAN')
      const list = jsonLdBlocks(html).find((b) => b['@type'] === 'BreadcrumbList')!
      const items = list.itemListElement as { name: string }[]
      expect(current[0]!.textContent).toBe(items.at(-1)!.name)
      expect(nav.lastElementChild).toBe(current[0])
      expect(nav.querySelector('a[aria-current]')).toBeNull()
      for (const sep of nav.querySelectorAll('span:not([aria-current])')) {
        expect(sep.getAttribute('aria-hidden')).toBe('true')
      }
    },
  )
})

describe('campeonatos disponíveis nos textos públicos', () => {
  const names = COMPETITION_CATALOG.map((c) => c.name)
  const home = new DOMParser().parseFromString(
    readFileSync(join(process.cwd(), 'index.html'), 'utf8'),
    'text/html',
  )
  const texts = [
    renderLlmsTxt(),
    ...[...home.querySelectorAll('meta[content]')].map((meta) => meta.getAttribute('content')!),
    ...guides.flatMap((g) => [
      g.title,
      g.teaser,
      g.description,
      g.intro,
      g.cta?.text ?? '',
      ...g.sections.flatMap((s) => [s.heading, ...s.body, s.figure?.caption ?? '']),
      ...(g.faq ?? []).flatMap((f) => [f.question, f.answer]),
    ]),
  ]
  const sentences = texts.flatMap((t) => t.split(/(?<=[.!?])\s+|\n/))
  const claim =
    /disponíve(l|is)|em andamento|(dá para criar|você cria) (um )?bolão|está no Palpitae|dê palpites n[oa]|a lista traz|rodadas que faltam/i
  const outOfCatalog = [
    ['Brasileirão', 'Série A'],
    ['Copa do Mundo'],
    ['Copa do Brasil'],
    ['Libertadores'],
    ['Liga dos Campeões', 'Champions'],
    ['Premier League', 'Campeonato Inglês'],
    ['La Liga'],
    ['Bundesliga'],
  ]
    .filter((aliases) => !names.some((name) => aliases.some((alias) => name.includes(alias))))
    .flat()

  it('só afirma disponíveis os campeonatos do catálogo', () => {
    for (const sentence of sentences) {
      if (!claim.test(sentence) || sentence.endsWith('?')) continue
      for (const league of outOfCatalog) assert.notInclude(sentence, league)
    }
  })
})

describe('guia bolão online grátis e links internos', () => {
  const parse = (html: string) => new DOMParser().parseFromString(html, 'text/html')

  it('mantém title e description antigos e troca só o H1 de bolao-online-gratis', () => {
    const guide = guides.find((g) => g.slug === 'bolao-online-gratis')!
    const doc = parse(renderGuide(guide))
    expect(doc.title).toBe('Criar bolão online grátis: como funciona — Palpitae')
    expect(doc.querySelector('meta[name="description"]')!.getAttribute('content')).toBe(
      'Criar bolão online grátis em 3 passos: entre com o Google, crie o grupo e mande o link. Palpites pelo celular e pontuação calculada a cada jogo.',
    )
    expect(doc.querySelector('h1')!.textContent).toBe(
      'Como escolher e testar um app de bolão online grátis',
    )
    expect(doc.querySelectorAll('article ul:first-of-type > li')).toHaveLength(3)
    const article = jsonLdBlocks(renderGuide(guide)).find((o) => o['@type'] === 'Article')
    expect(article?.headline).toBe(doc.querySelector('h1')!.textContent)
    const table = doc.querySelector('article table')!
    expect(table).not.toBeNull()
    expect(table.querySelectorAll('tbody tr')).toHaveLength(7)
    expect(table.textContent).toContain('Até 50 participantes por grupo')
    const figures = [...doc.querySelectorAll('figure.shot img')].map((img) =>
      img.getAttribute('src'),
    )
    expect(figures).toEqual([
      '/screenshots/guias/criar-grupo-pontuacao.png',
      '/screenshots/palpites.png',
    ])
    expect(doc.body.textContent).not.toContain('O que muda em relação ao bolão no papel')
    expect(doc.body.textContent).not.toContain('Regras de pontuação mais usadas')
  })

  it('renderiza todos os inlineLinks declarados sem deixar link morto', () => {
    for (const g of guides) {
      const doc = parse(renderGuide(g))
      for (const s of g.sections) {
        for (const link of s.inlineLinks ?? []) {
          const matched = [...doc.querySelectorAll('article p a')].find(
            (a) => a.getAttribute('href') === link.href && a.textContent === link.text,
          )
          assert.isDefined(matched, `${g.slug}: ${link.text} -> ${link.href}`)
        }
      }
    }
  })

  it('inclui links contextuais para /guias/bolao-online-gratis/ nos 4 guias previstos', () => {
    const expected: [string, string][] = [
      ['o-que-e-bolao-de-futebol', 'bolão online grátis'],
      ['como-organizar-um-bolao', 'bolão online'],
      ['planilha-de-bolao', 'app de bolão online grátis'],
      ['bolao-de-empresa', 'como conferir se o bolão online é grátis de verdade'],
    ]
    for (const [slug, anchor] of expected) {
      const guide = guides.find((g) => g.slug === slug)!
      const doc = parse(renderGuide(guide))
      const links = [...doc.querySelectorAll('article p a[href="/guias/bolao-online-gratis/"]')]
      expect(links.map((a) => a.textContent)).toContain(anchor)
    }
  })

  it('limita Continue lendo a 3 ou 4 guias relacionados sem autorreferência', () => {
    const slugs = new Set(guides.map((g) => g.slug))
    const incoming = new Set<string>()
    for (const g of guides) {
      const doc = parse(renderGuide(g))
      const hrefs = [...doc.querySelectorAll('nav.related a')].map((a) => a.getAttribute('href')!)
      expect(hrefs.length).toBeGreaterThanOrEqual(3)
      expect(hrefs.length).toBeLessThanOrEqual(4)
      expect(new Set(hrefs).size).toBe(hrefs.length)
      for (const href of hrefs) {
        const target = href.replace(/^\/guias\/|\/$/g, '')
        assert.notStrictEqual(target, g.slug)
        assert.isTrue(slugs.has(target), `${g.slug} -> ${href}`)
        incoming.add(target)
      }
    }
    expect(incoming).toEqual(slugs)
  })

  it('escapa texto em tabela e inlineLinks', () => {
    const html = renderGuide({
      ...guides[0],
      sections: [
        {
          heading: 'Teste',
          body: ['Veja <b>link</b> & mais.'],
          inlineLinks: [{ text: '<b>link</b>', href: '/guias/bolao-online-gratis/' }],
          table: {
            caption: 'Cap & <i>x</i>',
            headers: ['Col <1>'],
            rows: [['Val "a" & <b>b</b>']],
          },
        },
      ],
    })
    expect(html).toContain(
      '<p>Veja <a href="/guias/bolao-online-gratis/">&lt;b&gt;link&lt;/b&gt;</a> &amp; mais.</p>',
    )
    expect(html).toContain('<caption>Cap &amp; &lt;i&gt;x&lt;/i&gt;</caption>')
    expect(html).toContain('<th scope="col">Col &lt;1&gt;</th>')
    expect(html).toContain('<td data-label="Col &lt;1&gt;">Val &quot;a&quot; &amp; &lt;b&gt;b&lt;/b&gt;</td>')
  })
})
