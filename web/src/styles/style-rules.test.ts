import { expect, it } from 'vitest'
import variables from './variables.css?raw'

const stylesheets = import.meta.glob<string>('../**/*.css', {
  query: '?raw',
  import: 'default',
  eager: true,
})

const runtimeProperties = ['--consent-banner-height', '--fade-start', '--fade-end', '--tabs-offset']

const motionTokens = {
  '--ease-out': 'cubic-bezier(0.23, 1, 0.32, 1)',
  '--ease-in-out': 'cubic-bezier(0.77, 0, 0.175, 1)',
  '--ease-color': 'ease',
  '--duration-press-quick': '100ms',
  '--duration-press': '160ms',
  '--duration-tooltip': '125ms',
  '--duration-color': '150ms',
  '--duration-menu': '180ms',
  '--duration-collapse': '200ms',
  '--duration-modal-in': '250ms',
  '--duration-modal-out': '150ms',
  '--scale-press': '0.97',
  '--scale-press-card': '0.98',
  '--scale-menu-from': '0.95',
  '--scale-modal-from': '0.96',
  '--scale-tooltip-from': '0.97',
  '--offset-reveal': '4px',
}

function declarations(css: string) {
  return Object.fromEntries(
    [...css.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map(([, token, value]) => [
      token,
      value.trim(),
    ]),
  )
}

const tokens = declarations(variables.split('@media')[0])

it('define na folha de tokens todas as propriedades usadas pelo CSS', () => {
  const known = new Set([...Object.keys(tokens), ...runtimeProperties])
  const missing: string[] = []
  for (const [path, css] of Object.entries(stylesheets)) {
    const withoutComments = css.replace(/\/\*[\s\S]*?\*\//g, '')
    for (const [, name] of withoutComments.matchAll(/var\(\s*(--[\w-]+)/g)) {
      if (!known.has(name)) missing.push(`${path}: ${name}`)
    }
  }
  expect([...new Set(missing)]).toEqual([])
})

it('fixa as curvas, durações, escalas e deslocamentos da série', () => {
  expect(tokens).toMatchObject(motionTokens)
})

it('neutraliza toda escala e deslocamento quando o usuário pede movimento reduzido', () => {
  const reducedBlock = variables.match(
    /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{\s*:root\s*\{([^}]*)\}/,
  )
  expect(reducedBlock).not.toBeNull()
  const reduced = declarations(reducedBlock?.[1] ?? '')
  for (const name of Object.keys(tokens)) {
    if (name.startsWith('--scale-')) expect(reduced[name], name).toBe('1')
    if (name.startsWith('--offset-')) expect(reduced[name], name).toMatch(/^0(?:px)?$/)
  }
})
