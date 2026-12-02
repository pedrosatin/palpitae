import { expect, it } from 'vitest'
import packageJson from '../../package.json?raw'

const stylesheets = import.meta.glob<string>('../**/*.css', {
  query: '?raw',
  import: 'default',
  eager: true,
})

const sources = import.meta.glob<string>(
  ['../**/*.ts', '../**/*.tsx', '!../**/*.test.ts', '!../**/*.test.tsx'],
  { query: '?raw', import: 'default', eager: true },
)

const measuredHeightException = '../components/Collapse/Collapse.module.css'

const layoutProperty =
  /^(?:width|height|min-width|max-width|min-height|max-height|top|right|bottom|left|gap|row-gap|column-gap|flex-basis|inset(?:-[a-z-]+)?|margin(?:-[a-z-]+)?|padding(?:-[a-z-]+)?|grid-template-(?:columns|rows|areas))$/

const tokenSheet = './variables.css'

const rawColorBaseline: Record<string, number> = {
  '../components/Button/Button.module.css': 6,
  '../components/ConfirmModal/ConfirmModal.module.css': 7,
  '../components/CreateGroupModal/CreateGroupModal.module.css': 1,
  '../components/ErrorState/ErrorState.module.css': 2,
  '../components/GoogleLoginButton/GoogleLoginButton.module.css': 5,
  '../components/GroupPicksTab/GroupPicksTab.module.css': 1,
  '../components/Header/Header.module.css': 1,
  '../components/LeaderboardTab/LeaderboardTab.module.css': 2,
  '../components/MatchCard/MatchCard.module.css': 13,
  '../components/Modal/Modal.module.css': 1,
  '../components/PredictionsTab/PredictionsTab.module.css': 2,
  '../components/ShareButtons/ShareButtons.module.css': 1,
  '../components/StandingsTab/StandingsTab.module.css': 2,
  '../components/Tooltip/Tooltip.module.css': 1,
  '../components/modal-shared.module.css': 3,
  '../pages/AdminRadarPage/AdminRadarPage.module.css': 4,
  '../pages/GroupDetailPage/GroupDetailPage.module.css': 10,
  '../pages/LandingPage/LandingPage.module.css': 1,
  '../pages/SettingsPage/SettingsPage.module.css': 1,
}

const allowedBaseUi = new Set(['@base-ui/react/dialog', '@base-ui/react/menu'])

function stripComments(css: string) {
  return css.replace(/\/\*[\s\S]*?\*\//g, '')
}

function declarationsOf(css: string, property: RegExp) {
  const pattern = new RegExp(`(?:^|[{;\\s])(${property.source})\\s*:\\s*([^;}]+)`, 'g')
  return [...stripComments(css).matchAll(pattern)].map(([, name, value]) => ({
    property: name,
    value: value.replace(/\s+/g, ' ').trim(),
  }))
}

function splitList(value: string) {
  return value.split(/,(?![^(]*\))/).map((segment) => segment.trim())
}

function scaleZero(css: string) {
  const source = stripComments(css)
  return [
    ...source.matchAll(/scale(?:3d)?\(\s*0(?:\.0+)?\s*[,)]/g),
    ...source.matchAll(/(?:^|[{;\s])scale\s*:\s*0(?:\.0+)?\s*(?=[;}])/g),
    ...source.matchAll(/--scale-[\w-]+\s*:\s*0(?:\.0+)?\s*(?=[;}])/g),
  ].map(([match]) => match.trim())
}

function transitionedLayoutProperties(css: string) {
  const found: string[] = []
  for (const { property, value } of declarationsOf(css, /transition(?:-property)?/)) {
    for (const segment of splitList(value)) {
      const name = segment.split(/\s+/)[0]
      if (layoutProperty.test(name)) found.push(`${property}: ${name}`)
    }
  }
  return found
}

function longDurations(css: string) {
  const found: string[] = []
  const time = /(?<![\w.-])(\d*\.?\d+)(ms|s)\b/g
  const toMs = (amount: string, unit: string) => Number(amount) * (unit === 's' ? 1000 : 1)
  for (const { property, value } of declarationsOf(
    css,
    /transition|animation|[\w-]*-duration|--duration-[\w-]+/,
  )) {
    const literal = value.replace(/var\(--duration-[^)]*\)/g, '0ms').replace(/var\([^)]*\)/g, '')
    const times = [...literal.matchAll(time)].map(([, amount, unit]) => toMs(amount, unit))
    const considered =
      property === 'transition' || property === 'animation' ? times.slice(0, 1) : times
    if (considered.some((ms) => ms > 300)) found.push(`${property}: ${value}`)
  }
  return found
}

function rawColors(css: string) {
  const values = [...stripComments(css).matchAll(/[\w-]+\s*:\s*([^;{}]+)(?=[;}])/g)].map(
    ([, value]) => value.replace(/url\([^)]*\)/g, ''),
  )
  return values.flatMap((value) =>
    [...value.matchAll(/#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?)\(/g)].map(([match]) => match),
  )
}

function nonStylesheetOffenders(
  check: (css: string) => string[],
  skip: (path: string) => boolean = () => false,
) {
  return Object.entries(stylesheets)
    .filter(([path]) => !skip(path))
    .flatMap(([path, css]) => check(css).map((hit) => `${path}: ${hit}`))
}

it('encontra os arquivos de CSS e de código que as regras leem', () => {
  expect(Object.keys(stylesheets).length).toBeGreaterThan(20)
  expect(Object.keys(sources).length).toBeGreaterThan(50)
})

it('reconhece cada violação numa amostra, para a regra não apodrecer em silêncio', () => {
  expect(scaleZero('.a { transform: scale(0); }')).toHaveLength(1)
  expect(scaleZero('.a { transform: scale( 0 , 0 ); }')).toHaveLength(1)
  expect(scaleZero('.a { scale: 0; }')).toHaveLength(1)
  expect(scaleZero(':root { --scale-menu-from: 0; }')).toHaveLength(1)
  expect(scaleZero('.a { transform: scale(0.97); scale: 0.5; --scale-press: 1; }')).toEqual([])
  expect(transitionedLayoutProperties('.a { transition: width 1s, opacity 1s; }')).toEqual([
    'transition: width',
  ])
  expect(transitionedLayoutProperties('.a { transition-property: margin-left, color; }')).toEqual([
    'transition-property: margin-left',
  ])
  expect(
    transitionedLayoutProperties(
      '.a { transition: transform var(--duration-press) var(--ease-out), opacity 1s; }',
    ),
  ).toEqual([])
  expect(longDurations('.a { transition: opacity 400ms; }')).toHaveLength(1)
  expect(longDurations('.a { animation: pulse 0.5s; }')).toHaveLength(1)
  expect(longDurations(':root { --duration-modal-in: 1s; }')).toHaveLength(1)
  expect(longDurations('.a { animation-duration: 301ms; }')).toHaveLength(1)
  expect(longDurations('.a { transition: opacity var(--duration-color) 400ms; }')).toEqual([])
  expect(longDurations('.a { transition: opacity 300ms; }')).toEqual([])
  expect(rawColors('.a { color: #fff; border-color: #ff4d4f80; }')).toHaveLength(2)
  expect(rawColors('.a { color: rgb(0 0 0 / 0.5); background: rgba(0, 0, 0, 0.5); }')).toHaveLength(
    2,
  )
  expect(
    rawColors('.a { color: hsl(120 50% 50%); background: hsla(120, 50%, 50%, 0.5); }'),
  ).toHaveLength(2)
  expect(rawColors('.a { color: var(--color-primary); } /* #fff */ #root { top: 0; }')).toEqual([])
  expect(rawColors('#dead { top: 0; } a:not(#abc):hover { mask: url(#fade); }')).toEqual([])
  expect(rawColors('.a { background: linear-gradient(#fff, #000) }')).toHaveLength(2)
})

it('nunca parte de scale(0)', () => {
  expect(nonStylesheetOffenders(scaleZero)).toEqual([])
})

it('só transiciona transform, opacidade e cor; a altura medida do Collapse é a exceção', () => {
  expect(
    nonStylesheetOffenders(
      transitionedLayoutProperties,
      (path) => path === measuredHeightException,
    ),
  ).toEqual([])
  const collapse = stylesheets[measuredHeightException]
  if (collapse !== undefined) {
    expect(transitionedLayoutProperties(collapse)).toEqual(['transition: height'])
  }
})

it('anima em até 300 ms', () => {
  expect(nonStylesheetOffenders(longDurations)).toEqual([])
})

it('traz do Base UI só Dialog e Menu, e nunca o Sonner', () => {
  const imported = Object.entries(sources).flatMap(([path, code]) =>
    [...code.matchAll(/(?:from\s+|import\(\s*)['"](@base-ui[^'"]*)['"]/g)].map(([, specifier]) => ({
      path,
      specifier,
    })),
  )
  expect(imported.filter(({ specifier }) => !allowedBaseUi.has(specifier))).toEqual([])
  const manifest = JSON.parse(packageJson)
  const dependencies = Object.keys({ ...manifest.dependencies, ...manifest.devDependencies })
  expect(dependencies).not.toContain('sonner')
  expect(dependencies).not.toContain('@base-ui-components/react')
})

it('conta as cores escritas à mão por folha e não deixa nenhuma passar da sua contagem', () => {
  const counts = Object.fromEntries(
    Object.entries(stylesheets)
      .filter(([path]) => path !== tokenSheet)
      .map(([path, css]) => [path, rawColors(css).length] as const)
      .filter(([, count]) => count > 0),
  )
  const over = Object.entries(counts)
    .filter(([path, count]) => count > (rawColorBaseline[path] ?? 0))
    .map(([path, count]) => `${path}: ${count} > ${rawColorBaseline[path] ?? 0}`)
  expect(over).toEqual([])
})
