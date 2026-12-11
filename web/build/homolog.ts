import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { Plugin } from 'vite'

type Env = Record<string, string | undefined>

export const HOMOLOG_ROBOTS_TXT = 'User-agent: *\nDisallow: /\n'

export function isHomologBuild(env: Env): boolean {
  return env.VITE_HOMOLOG?.trim() === '1'
}

/** Acrescenta `X-Robots-Tag: noindex` à regra `/*` do `_headers`. */
export function withNoindexHeader(headers: string): string {
  const lines = headers.split('\n')
  const rule = lines.indexOf('/*')
  if (rule === -1) throw new Error('dist/_headers sem a regra /*: não há onde pôr o noindex.')
  lines.splice(rule + 1, 0, '  X-Robots-Tag: noindex')
  return lines.join('\n')
}

/**
 * Na homologação, troca o robots.txt por um que barra tudo e põe o noindex no
 * `_headers`. Roda depois que o Vite copia o `public/`, por cima da cópia.
 */
export function homologPlugin(): Plugin {
  let enabled = false
  let outDir = ''
  return {
    name: 'palpitae-homolog',
    apply: 'build',
    configResolved(config) {
      enabled = isHomologBuild(config.env) && !config.build.ssr
      outDir = resolve(config.root, config.build.outDir)
    },
    async writeBundle() {
      if (!enabled) return
      await writeFile(resolve(outDir, 'robots.txt'), HOMOLOG_ROBOTS_TXT)
      const headersPath = resolve(outDir, '_headers')
      await writeFile(headersPath, withNoindexHeader(await readFile(headersPath, 'utf8')))
    },
  }
}
