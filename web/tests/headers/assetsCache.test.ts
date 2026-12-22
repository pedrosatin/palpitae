// @vitest-environment node
import { existsSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import headersFile from '../../public/_headers?raw'

function rules(file: string): Map<string, Record<string, string>> {
  const parsed = new Map<string, Record<string, string>>()
  let current: Record<string, string> | null = null
  for (const raw of file.split('\n')) {
    if (!raw.trim() || raw.trimStart().startsWith('#')) continue
    if (!/^\s/.test(raw)) {
      current = {}
      parsed.set(raw.trim(), current)
      continue
    }
    if (!current) continue
    const separator = raw.indexOf(':')
    current[raw.slice(0, separator).trim().toLowerCase()] = raw.slice(separator + 1).trim()
  }
  return parsed
}

const RULES = rules(headersFile)

describe('indexação em public/_headers', () => {
  it('restringe o noindex do espelho ao host palpitae-web.pages.dev e cobre a entrada', () => {
    const robotsRules = [...RULES]
      .filter(([, headers]) => 'x-robots-tag' in headers)
      .map(([pattern, headers]) => [pattern, headers['x-robots-tag']])

    expect(robotsRules).toEqual([
      ['https://palpitae-web.pages.dev/*', 'noindex'],
      ['https://palpitae.com.br/entrar', 'noindex'],
      ['https://palpitae.com.br/entrar/*', 'noindex'],
    ])
  })
})

describe('cache dos assets em public/_headers', () => {
  it('/assets/* fica em cache por um ano, sem revalidar', () => {
    expect(RULES.get('/assets/*')?.['cache-control']).toBe('public, max-age=31536000, immutable')
  })

  it('só /assets/* define Cache-Control, então o HTML segue revalidável', () => {
    const withCacheControl = [...RULES]
      .filter(([, headers]) => 'cache-control' in headers)
      .map(([path]) => path)
    expect(withCacheControl).toEqual(['/assets/*'])
  })

  it('public/ não tem pasta assets, que levaria arquivo sem hash para /assets/', () => {
    expect(existsSync(new URL('../../public/assets', import.meta.url))).toBe(false)
  })
})
