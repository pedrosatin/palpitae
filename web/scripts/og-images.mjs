import { mkdir, readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'
import { runnerImport } from 'vite'

const root = fileURLToPath(new URL('..', import.meta.url))
const publicDir = join(root, 'public')
const read = (path) => readFile(join(root, path), 'utf8')

const tokens = await read('src/styles/variables.css')
const wordmark = await read('public/logo-text.svg')
const ball = await read('public/Icon.svg')
const { module } = await runnerImport(join(root, 'build/guides.ts'), { root, configFile: false })
const { guides, guideOgImagePath } = module

const escapeHtml = (text) =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')

const BASE_CSS = `
*{box-sizing:border-box;margin:0;padding:0}
body{width:1200px;height:630px;overflow:hidden;background:var(--color-bg);color:var(--color-text-primary);font-family:var(--font-family-base)}
h1{font-weight:var(--font-weight-bold);text-wrap:balance}
svg{display:block}
.muted{color:var(--color-text-secondary)}
.wordmark svg{width:250px;height:auto}
.split{display:grid;grid-template-columns:500px 1fr;gap:56px;height:100%;padding:0 56px 0 64px}
.pitch{display:flex;flex-direction:column;justify-content:space-between;padding:60px 0 56px}
.pitch h1{font-size:68px;line-height:1.08}
.pitch p{margin-top:24px;font-size:32px;line-height:1.35}
.address{font-size:26px}
.panel{display:flex;flex-direction:column;justify-content:center;min-width:0}
.panel h2{margin-bottom:14px;font-size:26px;font-weight:var(--font-weight-semibold);color:var(--color-text-secondary)}
.surface{overflow:hidden;border-radius:var(--radius-xl);background:var(--color-surface)}
.surface>*+*{border-top:2px solid var(--color-border)}
.button{display:flex;align-items:center;justify-content:center;border-radius:var(--radius-lg);background:var(--color-action);color:var(--color-on-action);font-weight:var(--font-weight-bold)}
`

const HOME_CSS = `
.match{padding:16px 20px 18px}
.teams{display:grid;grid-template-columns:1fr auto 1fr;align-items:center;gap:12px;font-size:24px;font-weight:var(--font-weight-medium)}
.team{display:flex;align-items:center;gap:10px}
.team:last-child{justify-content:flex-end}
.crest{display:grid;place-items:center;width:38px;height:40px;background:var(--color-border);clip-path:polygon(0 0,100% 0,100% 62%,50% 100%,0 62%);font-size:12px;font-weight:var(--font-weight-bold)}
.time{font-size:20px}
.score{display:grid;grid-template-columns:1fr 118px 1fr;align-items:center;gap:10px;margin-top:12px}
.stepper{display:grid;grid-template-columns:1fr 1fr 1fr;align-items:center;height:60px;overflow:hidden;border-radius:var(--radius-lg);background:var(--color-surface-elevated);font-size:28px;text-align:center}
.value{display:grid;place-items:center;height:100%;background:var(--color-bg);border-bottom:3px solid var(--color-edge);font-weight:var(--font-weight-bold)}
.state{display:flex;align-items:center;justify-content:center;gap:6px;font-size:19px;font-weight:var(--font-weight-semibold);white-space:nowrap}
.state.saved{color:var(--color-accent)}
.state.dirty{color:var(--color-warning)}
.panel .button{height:68px;margin-top:18px;font-size:28px}
`

const CHECK = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12.5l5 5L20 6.5"/></svg>`

const crest = (short) => `<span class="crest">${short}</span>`
const stepper = (value) =>
  `<div class="stepper"><span>−</span><span class="value">${value}</span><span>+</span></div>`

function match({ home, away, time, score, state, label }) {
  return `<div class="match">
    <div class="teams"><span class="team">${crest(home[1])}${home[0]}</span><span class="time muted">${time}</span><span class="team">${away[0]}${crest(away[1])}</span></div>
    <div class="score">${stepper(score[0])}<span class="state ${state}">${state === 'saved' ? CHECK : ''}${label}</span>${stepper(score[1])}</div>
  </div>`
}

const matches = [
  {
    home: ['Flamengo', 'FLA'],
    away: ['Palmeiras', 'PAL'],
    time: '16:00',
    score: [2, 1],
    state: 'saved',
    label: 'salvo',
  },
  {
    home: ['Botafogo', 'BOT'],
    away: ['Fluminense', 'FLU'],
    time: '18:30',
    score: [1, 1],
    state: 'dirty',
    label: 'não salvo',
  },
  {
    home: ['Grêmio', 'GRE'],
    away: ['Inter', 'INT'],
    time: '20:00',
    score: ['–', '–'],
    state: 'muted',
    label: 'sem palpite',
  },
]

function split(title, text, panel, extra = '') {
  return `<div class="split">
    <div class="pitch">
      <div class="wordmark">${wordmark}</div>
      <div><h1>${title}</h1><p class="muted">${text}</p>${extra}</div>
      <span class="address muted">palpitae.com.br</span>
    </div>
    <div class="panel">${panel}</div>
  </div>`
}

const home = split(
  'Bolões de futebol com seus amigos',
  'Grátis, sem apostas, entre amigos.',
  `<h2>Hoje, sábado</h2><div class="surface">${matches.map(match).join('')}</div><div class="button">Salvar 1 palpite</div>`,
)

const INVITE_CSS = `
.pitch h1{font-size:62px}
.pitch p{font-size:28px}
.pitch{justify-content:center;gap:40px}
.pitch .button{width:300px;height:68px;margin-top:32px;font-size:28px}
.address{display:none}
.row{display:grid;grid-template-columns:48px 1fr auto;align-items:center;gap:12px;height:96px;padding:0 32px;font-size:32px}
.row b{font-size:34px}
.row.mine{background:var(--color-mine);color:var(--color-on-mine);font-weight:var(--font-weight-bold)}
`

const row = ([position, name, points], mine = false) =>
  `<div class="row${mine ? ' mine' : ''}"><span class="muted">${position}</span><span>${name}</span><b>${points}</b></div>`

const invite = split(
  'Tem lugar pra você no nosso bolão',
  'Entre no grupo e dê seus palpites com a galera.',
  `<h2>Ranking</h2><div class="surface">${[
    [1, 'Marina', 57],
    [2, 'Rafa', 51],
    [3, 'Bia', 44],
  ]
    .map((entry) => row(entry))
    .join('')}${row([4, 'Você', '–'], true)}</div>`,
  '<div class="button">Entrar no grupo</div>',
)

const GUIDE_CSS = `
body{display:grid;grid-template-rows:128px 1fr 112px}
header{display:flex;align-items:center;gap:20px;padding:0 72px;background:var(--color-bar);color:var(--color-on-bar);border-bottom:2px solid var(--color-bar-line);font-size:34px;font-weight:var(--font-weight-semibold)}
header svg{width:60px;height:auto}
main{display:flex;align-items:center;min-height:0;padding:0 72px}
main h1{max-width:1040px;font-size:76px;line-height:1.14}
footer{display:flex;align-items:center;justify-content:space-between;margin:0 72px;border-top:2px solid var(--color-border);font-size:28px}
`

const guidePage = (guide) =>
  `<header>${ball}<span>Palpitaê · guias</span></header>
  <main><h1>${escapeHtml(guide.title)}</h1></main>
  <footer class="muted"><span>Bolões de futebol com seus amigos</span><span>palpitae.com.br</span></footer>`

const images = [
  { path: '/og-home-2026-12.png', css: HOME_CSS, body: home },
  { path: '/og-convite-2026-12.png', css: INVITE_CSS, body: invite },
  ...guides.map((guide) => ({
    path: guideOgImagePath(guide.slug),
    css: GUIDE_CSS,
    body: guidePage(guide),
  })),
]

const browser = await chromium.launch()
try {
  const page = await browser.newPage({
    viewport: { width: 1200, height: 630 },
    colorScheme: 'dark',
  })
  for (const { path, css, body } of images) {
    await page.setContent(
      `<!doctype html><html lang="pt-BR" data-theme="dark"><head><meta charset="utf-8"><style>${tokens}${BASE_CSS}${css}</style></head><body>${body}</body></html>`,
    )
    await page.evaluate(() => document.fonts.ready)
    const clipped = await page.evaluate(() =>
      [...document.querySelectorAll('h1, h2, p, span, .surface, .button')]
        .filter((element) => {
          const box = element.getBoundingClientRect()
          return (
            box.right > 1200 ||
            box.bottom > 630 ||
            box.top < 0 ||
            (element.scrollWidth > element.clientWidth + 1 && element.clientWidth > 0)
          )
        })
        .map((element) => element.textContent.trim().slice(0, 60)),
    )
    if (clipped.length) throw new Error(`${path}: texto fora da imagem: ${clipped.join(' | ')}`)
    const file = join(publicDir, path)
    await mkdir(dirname(file), { recursive: true })
    const png = await page.screenshot({ path: file })
    console.log(`${path} ${(png.length / 1024).toFixed(0)} KB`)
  }
} finally {
  await browser.close()
}
