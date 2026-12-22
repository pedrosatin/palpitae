// @vitest-environment node
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { buildEnvErrors } from './env'
import { HOMOLOG_ROBOTS_TXT, isHomologBuild, withNoindexHeader } from './homolog'

const publicHeaders = readFileSync(new URL('../public/_headers', import.meta.url), 'utf8')

describe('build da homologação', () => {
  it('só liga com VITE_HOMOLOG=1', () => {
    expect(isHomologBuild({ VITE_HOMOLOG: '1' })).toBe(true)
    expect(isHomologBuild({ VITE_HOMOLOG: '' })).toBe(false)
    expect(isHomologBuild({})).toBe(false)
  })

  it('põe o noindex na regra /* do _headers real, sem mexer no resto', () => {
    const patched = withNoindexHeader(publicHeaders)
    const lines = patched.split('\n')

    expect(lines[lines.indexOf('/*') + 1]).toBe('  X-Robots-Tag: noindex')
    expect(patched.replace('  X-Robots-Tag: noindex\n', '')).toBe(publicHeaders)
  })

  it('falha alto se o _headers perder a regra /*', () => {
    expect(() => withNoindexHeader('/assets/*\n  Cache-Control: x\n')).toThrow(/regra \/\*/)
  })

  it('o robots.txt barra o site inteiro', () => {
    expect(HOMOLOG_ROBOTS_TXT).toBe('User-agent: *\nDisallow: /\n')
  })

  it('recusa GA no build da homologação', () => {
    const base = { VITE_API_URL: '/api', VITE_AUTH_URL: 'https://api.homolog.palpitae.com.br' }
    expect(buildEnvErrors({ ...base, VITE_HOMOLOG: '1', VITE_GA_MEASUREMENT_ID: 'G-ABC' })).toEqual([
      'VITE_GA_MEASUREMENT_ID precisa ficar vazia no build da homologação (VITE_HOMOLOG=1).',
    ])
    expect(buildEnvErrors({ ...base, VITE_HOMOLOG: '1', VITE_GA_MEASUREMENT_ID: '' })).toEqual([])
    expect(buildEnvErrors({ ...base, VITE_GA_MEASUREMENT_ID: 'G-ABC' })).toEqual([])
  })
})
