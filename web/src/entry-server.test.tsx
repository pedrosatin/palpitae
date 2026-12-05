import { describe, it, expect } from 'vitest'
import indexHtml from '../index.html?raw'
import { render } from './entry-server'

describe('entry-server', () => {
  it('should render the app to a string', () => {
    const result = render()
    expect(typeof result).toBe('string')
    expect(result.length).toBeGreaterThan(0)

    expect(result).toContain('Bolões de futebol')
    expect(result).toContain('Palpitae')
  })

  it('no computador, só libera a primeira pintura depois de o hero inteiro ser lido', () => {
    const head = new DOMParser().parseFromString(indexHtml, 'text/html').head
    const expected = head.querySelector('link[rel="expect"][blocking="render"]')
    expect(expected?.getAttribute('media')).toBe('(min-width: 861px)')

    const landing = new DOMParser().parseFromString(render(), 'text/html')
    const afterHero = landing.querySelector(expected!.getAttribute('href')!)
    const hero = landing.querySelector('main section')
    expect(hero?.querySelector('picture')).not.toBeNull()
    expect(afterHero).toBe(hero?.nextElementSibling)
  })
})
