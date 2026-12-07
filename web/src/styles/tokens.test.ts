import { describe, expect, it } from 'vitest'
import css from './variables.css?raw'

function readTokens(selector: string) {
  const start = css.indexOf(`${selector} {`)
  if (start === -1) throw new Error(`Bloco ${selector} não encontrado`)
  const block = css.slice(start, css.indexOf('}', start))
  return new Map(
    Array.from(
      block.matchAll(/--color-([\w-]+):\s*(#[0-9a-f]{6}|var\(--color-[\w-]+\));/gi),
      ([, name, value]) => [name, value],
    ),
  )
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

const surfaces = ['bg', 'surface', 'surface-elevated']
const textPairs = [
  ...surfaces.flatMap((surface) =>
    ['text-primary', 'text-secondary', 'text-muted'].map((text) => [text, surface]),
  ),
  ['text-primary', 'border'],
  ['danger', 'border'],
  ['on-action', 'action'],
  ['on-action', 'action-hover'],
  ['accent', 'bg'],
  ['accent', 'surface'],
  ['accent', 'mine'],
  ['accent', 'surface-elevated'],
  ['danger', 'bg'],
  ['danger', 'surface'],
  ['danger', 'surface-elevated'],
  ['danger', 'mine'],
  ['on-mine', 'mine'],
  ['warning', 'surface'],
  ['warning', 'bg'],
  ['warning', 'warning-bg'],
  ['warning', 'surface-elevated'],
  ['info', 'surface'],
  ['on-danger', 'danger'],
  ['on-band', 'band'],
  ['band-muted', 'band'],
  ['band-accent', 'band'],
  ['on-band-accent', 'band-accent'],
  ['on-bar', 'bar'],
  ['bar-muted', 'bar'],
  ['bar-accent', 'bar'],
]
const controlPairs = [
  ...surfaces.map((surface) => ['focus', surface]),
  ['focus', 'band'],
  ['edge', 'surface'],
  ['edge', 'surface-elevated'],
  ['tab', 'bg'],
  ['tab', 'surface-elevated'],
  ['progress', 'surface'],
  ['progress', 'surface-elevated'],
  ...['standings-title', 'standings-continental', 'standings-relegation'].flatMap((zone) =>
    ['bg', 'surface'].map((surface) => [zone, surface]),
  ),
]

const dark = readTokens(':root')
const light = readTokens(':root[data-theme="light"]')

describe.each([
  { theme: 'escuro', tokens: dark },
  { theme: 'claro', tokens: new Map([...dark, ...light]) },
])('contraste no tema $theme', ({ tokens }) => {
  function token(name: string): string {
    const value = tokens.get(name)
    if (!value) throw new Error(`Token --color-${name} não encontrado`)
    const alias = value.match(/^var\(--color-([\w-]+)\)$/)
    return alias ? token(alias[1]) : value
  }

  it.each(textPairs)('%s sobre %s tem pelo menos 4,5:1', (foreground, background) => {
    expect(contrast(token(foreground), token(background))).toBeGreaterThanOrEqual(4.5)
  })

  it.each(controlPairs)('%s sobre %s tem pelo menos 3:1', (foreground, background) => {
    expect(contrast(token(foreground), token(background))).toBeGreaterThanOrEqual(3)
  })

  it('mantém a hierarquia entre primário, secundário e terciário', () => {
    const bg = token('bg')
    expect(contrast(token('text-primary'), bg)).toBeGreaterThan(
      contrast(token('text-secondary'), bg),
    )
    expect(contrast(token('text-secondary'), bg)).toBeGreaterThan(contrast(token('text-muted'), bg))
  })
})
