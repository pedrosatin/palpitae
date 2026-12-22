import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import * as ga from '../../analytics/ga'
import * as passkeys from '../../lib/passkeys'
import indexHtml from '../../../index.html?raw'
import LandingPage from './LandingPage'
import { LANDING_GUIDE_LINKS } from './guideLinks'
import { catalogEyebrow, catalogFaqAnswer, groupCatalog } from './competitionCatalog'

vi.mock('../../analytics/ga', () => ({ trackEvent: vi.fn() }))
vi.mock('../../lib/passkeys', async () => {
  const actual = await vi.importActual<typeof import('../../lib/passkeys')>('../../lib/passkeys')
  return {
    ...actual,
    tryImmediatePasskeyLogin: vi.fn(),
    prefetchImmediateLoginOptions: vi.fn(),
  }
})
const mockTrackEvent = vi.mocked(ga.trackEvent)
const mockTryImmediate = vi.mocked(passkeys.tryImmediatePasskeyLogin)

function renderPage() {
  return render(
    <MemoryRouter>
      <LandingPage />
    </MemoryRouter>,
  )
}

describe('LandingPage – analytics', () => {
  beforeEach(() => mockTrackEvent.mockClear())

  it('fires click_nav_recursos when the Recursos nav link is clicked', async () => {
    renderPage()
    await userEvent.click(screen.getByRole('link', { name: 'Recursos' }))
    expect(mockTrackEvent).toHaveBeenCalledWith('click_nav_recursos')
  })

  it('fires click_nav_pontuacao when the Pontuação nav link is clicked', async () => {
    renderPage()
    await userEvent.click(screen.getByRole('link', { name: 'Pontuação' }))
    expect(mockTrackEvent).toHaveBeenCalledWith('click_nav_pontuacao')
  })

  it('fires click_nav_faq when the Dúvidas nav link is clicked', async () => {
    renderPage()
    await userEvent.click(screen.getByRole('link', { name: 'Dúvidas' }))
    expect(mockTrackEvent).toHaveBeenCalledWith('click_nav_faq')
  })

  it('fires click_nav_entrar when the Entrar nav CTA is clicked', async () => {
    renderPage()
    await userEvent.click(screen.getByRole('link', { name: 'Entrar' }))
    expect(mockTrackEvent).toHaveBeenCalledWith('click_nav_entrar')
  })

  it('com completeSignIn impede o segundo clique de navegar enquanto busy', async () => {
    let resolveLogin: (value: 'ok' | 'fallback') => void = () => undefined
    mockTryImmediate.mockImplementation(
      () =>
        new Promise<'ok' | 'fallback'>((resolve) => {
          resolveLogin = resolve
        }),
    )
    const completeSignIn = vi.fn().mockResolvedValue(undefined)
    render(
      <MemoryRouter>
        <LandingPage completeSignIn={completeSignIn} />
      </MemoryRouter>,
    )

    const entrar = screen.getByRole('link', { name: 'Entrar' })
    await userEvent.click(entrar)
    await waitFor(() => expect(mockTryImmediate).toHaveBeenCalledTimes(1))
    expect(entrar).toHaveAttribute('aria-disabled', 'true')

    await userEvent.click(entrar)
    expect(mockTryImmediate).toHaveBeenCalledTimes(1)

    resolveLogin('fallback')
    await waitFor(() => expect(entrar).not.toHaveAttribute('aria-disabled'))
  })

  it('fires click_hero_ver_como_funciona when the secondary hero link is clicked', async () => {
    renderPage()
    await userEvent.click(screen.getByRole('link', { name: /Ver como funciona/i }))
    expect(mockTrackEvent).toHaveBeenCalledWith('click_hero_ver_como_funciona')
  })

  it('fires click_landing_brand when the brand logo is clicked', async () => {
    renderPage()
    await userEvent.click(screen.getByRole('link', { name: 'Palpitae' }))
    expect(mockTrackEvent).toHaveBeenCalledWith('click_landing_brand')
  })
})

describe('LandingPage – herói', () => {
  it('diz no subtítulo que é grátis, sem apostas e entre amigos', () => {
    renderPage()
    const subtitle = screen.getByText(/^Grátis, sem apostas, entre amigos\.$/)
    expect(subtitle.tagName).toBe('P')
  })

  it('preserva o title e repete a mesma descrição na meta, no og e no twitter', () => {
    const doc = new DOMParser().parseFromString(indexHtml, 'text/html')
    expect(doc.title).toBe('Palpitae | Bolão de futebol online grátis com os amigos')
    const descriptions = [
      'meta[name="description"]',
      'meta[property="og:description"]',
      'meta[name="twitter:description"]',
    ].map((selector) => doc.querySelector(selector)?.getAttribute('content'))
    expect(descriptions).toEqual(
      Array(3).fill(
        'Bolão de futebol online e grátis. Crie um grupo privado com os amigos, dê palpites rodada a rodada e veja a classificação atualizada a cada jogo.',
      ),
    )
  })
})

describe('LandingPage – âncoras do nav', () => {
  it('renders a section for every in-page nav anchor', () => {
    const { container } = renderPage()
    const hashes = [...container.querySelectorAll('a[href^="#"]')].map((a) =>
      (a.getAttribute('href') as string).slice(1),
    )
    expect(hashes.length).toBeGreaterThan(0)
    for (const hash of hashes) {
      expect(container.querySelector(`#${hash}`), `sem seção para #${hash}`).not.toBeNull()
    }
  })
})

describe('LandingPage – campeonatos', () => {
  it('lista os campeonatos do catálogo por região, na seção e no FAQ', () => {
    renderPage()
    const section = screen.getByRole('region', { name: 'Escolha o campeonato do seu bolão' })
    for (const group of groupCatalog()) {
      expect(within(section).getByRole('heading', { name: group.label })).toBeInTheDocument()
      for (const name of group.names) {
        expect(within(section).getByText(name)).toBeInTheDocument()
      }
    }
    expect(screen.getByText(catalogFaqAnswer())).toBeInTheDocument()
    expect(within(section).getByText(new RegExp(`^${catalogEyebrow()}\\.`))).toBeInTheDocument()
  })

  it('não cita um campeonato com temporada na seção nem no FAQ', () => {
    renderPage()
    expect(screen.queryByText(/Série A 2026/)).not.toBeInTheDocument()
  })
})

const ALT_GRUPOS = /^Tela de grupos do Palpitae no celular/
const ALT_PALPITES = /^Tela de palpites de uma rodada/
const ALT_RANKING = /^Ranking do bolão no celular/

describe('LandingPage – preview antes do OAuth', () => {
  it('mostra palpite, ranking e grupo em capturas de celular de 360 px, com alt e altura', () => {
    renderPage()
    const shots = [
      [ALT_PALPITES, '/screenshots/palpites', '524'],
      [ALT_RANKING, '/screenshots/ranking', '450'],
      [ALT_GRUPOS, '/screenshots/grupos', '444'],
    ] as const
    for (const [alt, path, height] of shots) {
      const img = screen.getByAltText(alt)
      expect(img).toHaveAttribute('src', `${path}.png`)
      expect(img).toHaveAttribute('width', '360')
      expect(img).toHaveAttribute('height', height)
      expect(img.closest('picture')!.querySelector('source')).toHaveAttribute(
        'srcset',
        `${path}.webp`,
      )
    }
  })

  it('explica entrada no meio da temporada e a ausência de importação de planilha', () => {
    renderPage()
    expect(screen.getByText('Posso entrar no meio da temporada?')).toBeInTheDocument()
    expect(
      screen.getByText(
        /começa com 0 pontos no que já passou e disputa a partir das rodadas ainda abertas/,
      ),
    ).toBeInTheDocument()
    expect(screen.getByText('Dá para importar uma planilha de bolão?')).toBeInTheDocument()
    expect(screen.getByText(/não importa planilha/i)).toBeInTheDocument()
    expect(
      screen.getByText(/importação de palpites entre grupos do próprio Palpitae/i),
    ).toBeInTheDocument()
  })

  it('não exibe Copa 2026 nem John Doe na página', () => {
    const { container } = renderPage()
    expect(container.textContent).not.toMatch(/Copa 2026/)
    expect(container.textContent).not.toMatch(/John Doe/)
    for (const img of container.querySelectorAll('img')) {
      expect(img.getAttribute('alt') ?? '').not.toMatch(/Copa 2026|John Doe/)
      expect(img.getAttribute('src') ?? '').not.toMatch(/john|doe/i)
    }
  })
})

describe('LandingPage – links para os guias', () => {
  beforeEach(() => mockTrackEvent.mockClear())

  it('links each featured guide with its search-term anchor, plus the /guias/ index', () => {
    renderPage()
    const section = screen.getByRole('region', { name: 'Guias para montar seu bolão' })
    for (const g of LANDING_GUIDE_LINKS) {
      const link = within(section).getByRole('link', { name: g.label })
      expect(link).toHaveAttribute('href', `/guias/${g.slug}/`)
    }
    expect(within(section).getByRole('link', { name: /todos os guias/i })).toHaveAttribute(
      'href',
      '/guias/',
    )
    expect(LANDING_GUIDE_LINKS.map((g) => g.label)).toEqual(
      expect.arrayContaining(['Bolão do Brasileirão', 'Bolão online grátis']),
    )
  })

  it('fires click_landing_guia with the guide slug', async () => {
    renderPage()
    const [first] = LANDING_GUIDE_LINKS
    const link = screen.getByRole('link', { name: first.label })
    link.addEventListener('click', (e) => e.preventDefault())
    await userEvent.click(link)
    expect(mockTrackEvent).toHaveBeenCalledWith('click_landing_guia', { guia: first.slug })
  })
})

describe('LandingPage – rodapé', () => {
  it('liga para a política de privacidade', () => {
    renderPage()
    const footer = screen.getByRole('contentinfo')
    expect(within(footer).getByRole('link', { name: 'Política de privacidade' })).toHaveAttribute(
      'href',
      '/privacidade',
    )
  })

  it('liga para o site do autor com o texto do crédito', async () => {
    mockTrackEvent.mockClear()
    renderPage()
    const footer = screen.getByRole('contentinfo')
    const author = within(footer).getByRole('link', { name: 'Feito por Pedro Satin' })
    expect(author).toHaveAttribute('href', 'https://pedrosatin.com')
    author.addEventListener('click', (event) => event.preventDefault())
    await userEvent.click(author)
    expect(mockTrackEvent).toHaveBeenCalledWith('click_footer_autor')
  })

  it('mostra o contato público como texto com mailto', () => {
    renderPage()
    const footer = screen.getByRole('contentinfo')
    const contact = within(footer).getByRole('link', { name: 'privacidade@palpitae.com.br' })
    expect(contact).toHaveAttribute('href', 'mailto:privacidade@palpitae.com.br')
    expect(contact.parentElement).toHaveTextContent('Contato: privacidade@palpitae.com.br')
  })
})

describe('LandingPage – carregamento das capturas', () => {
  it('carrega eager só a captura do topo, a mesma do preload', () => {
    renderPage()
    const hero = screen.getByAltText(ALT_PALPITES)
    expect(hero).toHaveAttribute('loading', 'eager')
    expect(hero.getAttribute('fetchpriority')).toBe('high')
    for (const alt of [ALT_RANKING, ALT_GRUPOS]) {
      expect(screen.getByAltText(alt)).toHaveAttribute('loading', 'lazy')
      expect(screen.getByAltText(alt).getAttribute('fetchpriority')).toBeNull()
    }
    const doc = new DOMParser().parseFromString(indexHtml, 'text/html')
    expect(doc.querySelector('link[rel="preload"][as="image"]')?.getAttribute('href')).toBe(
      hero.closest('picture')!.querySelector('source')!.getAttribute('srcset'),
    )
  })
})
