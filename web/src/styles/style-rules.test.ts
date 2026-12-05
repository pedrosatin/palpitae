import { expect, it } from 'vitest'
import variables from './variables.css?raw'

const stylesheets = import.meta.glob<string>('../**/*.css', {
  query: '?raw',
  import: 'default',
  eager: true,
})

const runtimeProperties = [
  '--consent-banner-height',
  '--fade-start',
  '--fade-end',
  '--tabs-offset',
  '--transform-origin',
  '--available-width',
  '--available-height',
  '--save-bar-height',
]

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

const timingProperties = [
  'transition',
  'transition-duration',
  'transition-timing-function',
  'animation',
  'animation-duration',
  'animation-timing-function',
]

function timingDeclarations() {
  const found: { path: string; property: string; value: string }[] = []
  const pattern = new RegExp(`(?:^|[{;\\s])(${timingProperties.join('|')})\\s*:\\s*([^;}]+)`, 'g')
  for (const [path, css] of Object.entries(stylesheets)) {
    if (path.endsWith('/variables.css')) continue
    const withoutComments = css.replace(/\/\*[\s\S]*?\*\//g, '')
    for (const [, property, value] of withoutComments.matchAll(pattern)) {
      found.push({ path, property, value: value.replace(/\s+/g, ' ').trim() })
    }
  }
  return found
}

it('encontra as declarações de transição e animação dos componentes', () => {
  expect(timingDeclarations().length).toBeGreaterThan(20)
})

it('usa só tokens de duração e curva fora da folha de tokens', () => {
  const raw = timingDeclarations().filter(({ value }) => {
    const withoutTokens = value.replace(/var\(\s*--[\w-]+\s*\)/g, '')
    return (
      /(?:^|[\s,(])\d*\.?\d+m?s\b/.test(withoutTokens) ||
      /\b(?:ease|ease-in|ease-out|ease-in-out|linear|step-start|step-end)\b|cubic-bezier\(|steps\(/.test(
        withoutTokens,
      )
    )
  })
  expect(raw).toEqual([])
})

it('lista a propriedade de cada transição, sem all e sem token solto', () => {
  const unnamed = timingDeclarations().filter(({ property, value }) => {
    if (property !== 'transition' || value === 'none') return false
    return value
      .split(/,(?![^(]*\))/)
      .map((segment) => segment.trim())
      .some((segment) => /^(?:all\b|var\()/.test(segment))
  })
  expect(unnamed).toEqual([])
  expect(Object.keys(tokens).filter((name) => name.startsWith('--transition-'))).toEqual([])
})

const firstScreens = [
  '../components/PublicEntry/PublicEntry.module.css',
  '../pages/LandingPage/LandingPage.module.css',
]

const appRoots = [
  './global.css',
  '../pages/DashboardPage/DashboardPage.module.css',
  '../pages/GroupDetailPage/GroupDetailPage.module.css',
  '../pages/SettingsPage/SettingsPage.module.css',
  '../pages/admin-shared.module.css',
]

function minHeights(path: string) {
  const css = stylesheets[path]
  expect(css, path).toBeDefined()
  return [...css.matchAll(/min-height\s*:\s*([^;}]+)/g)].map(([, value]) => value.trim())
}

it('não usa 100vh, que no celular passa da área visível', () => {
  const offenders = Object.entries(stylesheets)
    .filter(([, css]) => /\b100vh\b/.test(css.replace(/\/\*[\s\S]*?\*\//g, '')))
    .map(([path]) => path)
  expect(offenders).toEqual([])
})

it('usa 100svh nas primeiras telas e 100dvh nas raízes do app', () => {
  for (const path of firstScreens) expect(minHeights(path), path).toContain('100svh')
  for (const path of appRoots) expect(minHeights(path), path).toContain('100dvh')
})

const mouseOnly = '@media (hover: hover) and (pointer: fine)'

function hoverRules() {
  const found: { path: string; selector: string; mouseOnly: boolean }[] = []
  for (const [path, css] of Object.entries(stylesheets)) {
    const source = css.replace(/\/\*[\s\S]*?\*\//g, '')
    const open: string[] = []
    let start = 0
    for (let index = 0; index < source.length; index++) {
      const char = source[index]
      if (char === '{') {
        const prelude = source.slice(start, index).replace(/\s+/g, ' ').trim()
        if (prelude.includes(':hover')) {
          found.push({ path, selector: prelude, mouseOnly: open.includes(mouseOnly) })
        }
        open.push(prelude)
        start = index + 1
      } else if (char === '}') {
        open.pop()
        start = index + 1
      } else if (char === ';') {
        start = index + 1
      }
    }
  }
  return found
}

it('encontra as regras de hover dos componentes', () => {
  expect(hoverRules().length).toBeGreaterThan(20)
})

it('deixa todo :hover dentro do media query de mouse, para o toque não prender o estado', () => {
  const ungated = hoverRules()
    .filter((rule) => !rule.mouseOnly)
    .map(({ path, selector }) => `${path}: ${selector}`)
  expect(ungated).toEqual([])
})

it('usa tokens de cor na barra de salvar', () => {
  const css = stylesheets['../components/PredictionsTab/SaveBar.module.css']
  const rules = [...css.matchAll(/[^{}]*\.(?:bar|button|status)[^{}]*\{([^}]+)\}/g)]
  expect(rules.length).toBeGreaterThan(0)
  expect(rules.map(([, declarations]) => declarations).join(' ')).not.toMatch(/#[0-9a-f]{3,8}\b/i)
})

it('proíbe backdrop-filter no app e nas páginas estáticas', () => {
  const staticStyles = import.meta.glob<string>('../../build/{analytics,guides}.ts', {
    query: '?raw',
    import: 'default',
    eager: true,
  })
  const usesBackdrop = Object.entries({ ...stylesheets, ...staticStyles })
    .filter(([, source]) => /\b(?:-webkit-)?backdrop-filter\s*:/i.test(source))
    .map(([path]) => path)
  expect(usesBackdrop).toEqual([])
})

const buttonSheets = [
  '../components/Button/Button.module.css',
  '../components/ConfirmModal/ConfirmModal.module.css',
  '../components/CookieConsent/CookieConsent.module.css',
]

function rules(css: string) {
  return [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(
    ([, selector, body]) => ({ selector: selector.trim(), body }),
  )
}

it('não desenha contorno nos botões nem nas escolhas de cookies', () => {
  const outlined = buttonSheets.flatMap((path) =>
    rules(stylesheets[path])
      .filter(({ selector }) => !selector.includes('.banner'))
      .flatMap(({ selector, body }) =>
        [...body.matchAll(/(?:^|[;\s])(border(?:-color)?)\s*:\s*([^;]+)/g)]
          .filter(([, , value]) => !/^(?:0|none|transparent|1px solid transparent)$/.test(value.trim()))
          .map(([, property, value]) => `${path} ${selector}: ${property}: ${value.trim()}`),
      ),
  )
  expect(outlined).toEqual([])
  expect(stylesheets['../components/tab-shared.module.css']).not.toMatch(
    /\.navBtn\s*\{[^}]*border:\s*1px/,
  )
})

it('desabilita com a mesma opacidade, pelo token', () => {
  const disabled = Object.entries(stylesheets).flatMap(([path, css]) =>
    rules(css)
      .filter(({ selector }) => /:disabled|\[data-disabled\]|:read-only/.test(selector))
      .filter(({ selector }) => !selector.includes(':not('))
      .flatMap(({ selector, body }) =>
        [...body.matchAll(/(?:^|[;\s])opacity\s*:\s*([^;]+)/g)]
          .filter(([, value]) => !['1', 'var(--opacity-disabled)'].includes(value.trim()))
          .map(([, value]) => `${path} ${selector}: ${value.trim()}`),
      ),
  )
  expect(disabled).toEqual([])
  expect(tokens['--opacity-disabled']).toBe('0.5')
})
