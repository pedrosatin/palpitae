import { expect, test, type Page } from '@playwright/test'
import { DEMO, mockApi } from './support/mockApi.ts'
import { gate } from './support/skeleton.ts'

const TOLERANCE = 2
const GROUP = `/grupos/${DEMO.ownerGroupId}`
const GROUP_API = new RegExp(`/api/groups/${DEMO.ownerGroupId}$`)
const LIST_API = /\/api\/groups(\?.*)?$/
const MATCHES_API = /\/api\/matches\?/

const ANCHORS = {
  barra: '[class*="_importBar_"]',
  rodada: '[class*="_roundHeading_"]',
  dia: '[class*="_dayHeader_"]',
  cartao: '[class*="_card_"]',
  mandante: '[class*="_card_"] [class*="_team_"] > [class*="_md_"]',
  visitante: '[class*="_card_"] [class*="_teamAway_"] > [class*="_md_"]',
  stepperMandante: '[class*="_card_"] [class*="_stepper_"]:first-child',
  stepperVisitante: '[class*="_card_"] [class*="_stepper_"]:last-child',
}

async function anchors(page: Page) {
  await page.evaluate(() => document.fonts.ready)
  return page.evaluate((selectors) => {
    const main = document.querySelector('main')!
    return Object.fromEntries(
      Object.entries(selectors).map(([name, selector]) => {
        const box = main.querySelector(selector)?.getBoundingClientRect()
        return [name, box ? [box.x, box.y + window.scrollY, box.width, box.height] : null]
      }),
    )
  }, ANCHORS)
}

type Anchors = Awaited<ReturnType<typeof anchors>>

function expectSame(pending: Anchors, loaded: Anchors) {
  for (const name of Object.keys(ANCHORS)) {
    const before = pending[name]
    const after = loaded[name]
    expect(before, `${name} ausente no pendente`).not.toBeNull()
    expect(after, `${name} ausente no carregado`).not.toBeNull()
    before!.forEach((value, index) => {
      expect(Math.abs(value - after![index]), `${name}[${index}]`).toBeLessThanOrEqual(TOLERANCE)
    })
  }
}

async function gateAll(page: Page) {
  return {
    group: await gate(page, GROUP_API),
    list: await gate(page, LIST_API),
    matches: await gate(page, MATCHES_API),
  }
}

async function seeLoading(page: Page, label: 'grupo' | 'jogos') {
  await expect(page.getByText(`Carregando ${label}...`)).toBeAttached({ timeout: 20000 })
}

async function loaded(page: Page) {
  await expect(page.getByRole('group', { name: / contra / }).first()).toBeVisible({
    timeout: 20000,
  })
  await expect(page.getByText('Carregando jogos...')).toHaveCount(0)
}

async function expectNoSideScroll(page: Page) {
  const { scroll, client } = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    client: document.documentElement.clientWidth,
  }))
  expect(scroll).toBeLessThanOrEqual(client)
}

async function secondVisit(page: Page) {
  const gates = await gateAll(page)
  await page.reload()
  await seeLoading(page, 'grupo')
  const group = await anchors(page)
  await expectNoSideScroll(page)
  gates.group()
  await seeLoading(page, 'jogos')
  gates.matches()
  const slowList = await anchors(page)
  await expectNoSideScroll(page)
  gates.list()
  await loaded(page)
  const done = await anchors(page)
  expectSame(group, done)
  expectSame(slowList, done)
  return done
}

type Patch = { list?: object; detail?: object }

async function patchApi(page: Page, patch: Patch) {
  await page.addInitScript(
    ({ list, detail, groupPath }) => {
      const original = window.fetch
      window.fetch = async (input, init) => {
        const response = await original(input, init)
        const url = new URL(input instanceof Request ? input.url : String(input), location.href)
        const target = url.pathname === '/api/groups' ? list : detail
        if (!target || !['/api/groups', groupPath].includes(url.pathname)) return response
        const body = await response.json()
        if (body.group) Object.assign(body.group, target)
        for (const group of body.groups ?? []) Object.assign(group, target)
        return Response.json(body, { status: response.status })
      }
    },
    { ...patch, groupPath: `/api/groups/${DEMO.ownerGroupId}` },
  )
}

for (const width of [320, 390, 1280]) {
  test.describe(`âncoras do Palpitar a ${width} px`, () => {
    test.use({ viewport: { width, height: 844 }, isMobile: width < 900, hasTouch: width < 900 })
    test.setTimeout(60000)

    test('URL direta na primeira visita, com a lista de grupos já carregada', async ({ page }) => {
      await mockApi(page)
      const releaseMatches = await gate(page, MATCHES_API)
      await page.goto(GROUP)
      await seeLoading(page, 'jogos')
      await expect.poll(async () => (await anchors(page)).barra).not.toBeNull()
      const pending = await anchors(page)
      releaseMatches()
      await loaded(page)
      expectSame(pending, await anchors(page))
    })

    test('segunda visita, com grupo, lista e jogos lentos', async ({ page }) => {
      await mockApi(page)
      await page.goto(GROUP)
      await loaded(page)
      await secondVisit(page)
    })

    test('segunda visita com o seletor de importar aberto', async ({ page }) => {
      await mockApi(page)
      await patchApi(page, { list: { points_exact: 3 } })
      await page.goto(GROUP)
      await loaded(page)
      await expect(page.getByRole('button', { name: 'Importar', exact: true })).toBeVisible()
      await secondVisit(page)
    })

    test('vindo do Painel', async ({ page }) => {
      await mockApi(page)
      await page.goto('/')
      const link = page.locator(`a[href="${GROUP}"]`).first()
      await expect(link).toBeVisible()
      const releaseGroup = await gate(page, GROUP_API)
      const releaseMatches = await gate(page, MATCHES_API)
      await link.click()
      await seeLoading(page, 'grupo')
      const group = await anchors(page)
      releaseGroup()
      await seeLoading(page, 'jogos')
      const games = await anchors(page)
      releaseMatches()
      await loaded(page)
      const done = await anchors(page)
      expectSame(group, done)
      expectSame(games, done)
    })
  })
}

test.describe('âncoras do Palpitar a 390 px com fonte raiz de 20px', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })

  test('o esqueleto acompanha a fonte maior', async ({ page }) => {
    await page.addInitScript(() => {
      document.addEventListener('DOMContentLoaded', () => {
        const style = document.createElement('style')
        style.textContent = 'html { font-size: 20px !important; }'
        document.head.append(style)
      })
    })
    await mockApi(page)
    await page.goto(GROUP)
    await loaded(page)
    await expect(page.locator('html')).toHaveCSS('font-size', '20px')
    await secondVisit(page)
  })
})

async function expectMembersSkeleton(page: Page) {
  const region = page.getByRole('status')
  await expect(region).toHaveCount(1)
  await expect(region).toContainText('Carregando grupo...')
  await expect(region.locator('[class*="_item_"]').first()).toBeAttached()
  await expect(region.locator('[class*="_card_"]')).toHaveCount(0)
}

test.describe('pré-temporada a 390 px', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
  const preseason = { preseason: { schedule_expected_on: null } }

  test('vindo do Painel, a lista em cache leva ao esqueleto de membros', async ({ page }) => {
    await mockApi(page)
    await patchApi(page, { list: { preseason_pending: true } })
    await page.goto('/')
    const link = page.locator(`a[href="${GROUP}"]`).first()
    await expect(link).toBeVisible()
    await gate(page, GROUP_API)
    await link.click()
    await expectMembersSkeleton(page)
  })

  test('por URL direta, a memória da visita leva ao esqueleto de membros', async ({ page }) => {
    await mockApi(page)
    await patchApi(page, { detail: preseason })
    await page.goto(GROUP)
    await expect(page.getByRole('heading', { name: 'Pré-temporada' })).toBeVisible()
    await gate(page, GROUP_API)
    await gate(page, LIST_API)
    await page.reload()
    await expectMembersSkeleton(page)
  })
})

async function skeletonState(page: Page) {
  return page.getByRole('status').evaluate((region) => {
    const sheen = region.lastElementChild!
    const [sweep] = sheen.getAnimations({ subtree: true })
    return {
      opacity: Number(getComputedStyle(region).opacity),
      clock: sweep
        ? Number(sweep.currentTime) - Number(sweep.effect!.getTiming().delay)
        : Number.NaN,
      now: Number(document.timeline.currentTime),
    }
  })
}

test.describe('continuidade do esqueleto a 390 px', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })

  test('da carga do grupo à dos jogos não pisca nem recomeça', async ({ page }) => {
    await mockApi(page)
    const releaseGroup = await gate(page, GROUP_API)
    await gate(page, MATCHES_API)
    await page.goto(GROUP)
    await seeLoading(page, 'grupo')
    await page.waitForTimeout(900)
    await expect(page.getByRole('status')).toHaveCount(1)
    const before = await skeletonState(page)
    expect(before.opacity).toBe(1)

    releaseGroup()
    await seeLoading(page, 'jogos')
    await expect(page.getByRole('status')).toHaveCount(1)
    const after = await skeletonState(page)
    expect(after.opacity).toBe(1)
    expect(Math.abs(after.clock - before.clock - (after.now - before.now))).toBeLessThan(20)
  })

  test('atraso do navegador para desenhar não faz o brilho saltar na troca', async ({ page }) => {
    await page.addInitScript(() => {
      new MutationObserver((_, observer) => {
        if (!document.querySelector('[role="status"]')) return
        observer.disconnect()
        const until = performance.now() + 300
        while (performance.now() < until);
      }).observe(document, { childList: true, subtree: true })
    })
    await mockApi(page)
    const releaseGroup = await gate(page, GROUP_API)
    await gate(page, MATCHES_API)
    await page.goto(GROUP)
    await seeLoading(page, 'grupo')
    await page.waitForTimeout(900)
    const before = await skeletonState(page)

    releaseGroup()
    await seeLoading(page, 'jogos')
    const after = await skeletonState(page)
    expect(Math.abs(after.clock - before.clock - (after.now - before.now))).toBeLessThan(20)
  })

  test('nada aparece antes de 200 ms e as barras aparecem depois', async ({ page }) => {
    await mockApi(page)
    await gate(page, GROUP_API)
    await page.goto(GROUP)
    await seeLoading(page, 'grupo')
    const opacities = await page.getByRole('status').evaluate((region) => {
      const [appear] = region.getAnimations()
      appear.pause()
      const elapsedBeforeMount = parseFloat(
        getComputedStyle(region).getPropertyValue('--skeleton-elapsed'),
      )
      return [0, 199, 450].map((time) => {
        appear.currentTime = time - elapsedBeforeMount
        return getComputedStyle(region).opacity
      })
    })
    expect(opacities).toEqual(['0', '0', '1'])
  })

  test('outro grupo aberto em seguida começa do zero', async ({ page }) => {
    await mockApi(page)
    await gate(page, GROUP_API)
    await gate(page, new RegExp(`/api/groups/${DEMO.memberGroupId}$`))
    await page.goto(GROUP)
    await seeLoading(page, 'grupo')
    await page.waitForTimeout(900)

    const fresh = await page.evaluate(async (path) => {
      const previous = document.querySelector('[role="status"]')
      history.pushState({}, '', path)
      dispatchEvent(new PopStateEvent('popstate'))
      let region = previous
      while (!region || region === previous) {
        await new Promise((resolve) => {
          setTimeout(resolve)
        })
        region = document.querySelector('[role="status"]')
      }
      const [appear] = region.getAnimations()
      return {
        opacity: getComputedStyle(region).opacity,
        delay: appear.effect!.getTiming().delay,
      }
    }, `/grupos/${DEMO.memberGroupId}`)
    expect(fresh).toEqual({ opacity: '0', delay: 200 })
  })

  test('com movimento reduzido não há brilho', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await mockApi(page)
    await gate(page, GROUP_API)
    await page.goto(GROUP)
    await seeLoading(page, 'grupo')
    const sheen = page.getByRole('status').locator(':scope > :last-child')
    await expect(sheen).toHaveCSS('display', 'none')
    expect(Number.isNaN((await skeletonState(page)).clock)).toBe(true)
  })
})
