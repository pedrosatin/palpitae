import { expect, test, type Locator, type Page } from '@playwright/test'
import { DEMO, openSignedIn } from './support/mockApi.ts'

const IDENTITY = ['none', 'matrix(1, 0, 0, 1, 0, 0)']
const group = `/grupos/${DEMO.ownerGroupId}`

type Start = {
  role: string
  ending: boolean
  scale: number
  transform: string
  opacity: string
  duration: number
}

async function recordStarts(page: Page) {
  await page.evaluate(() => {
    const starts: Start[] = []
    Object.assign(window, { overlayStarts: starts })
    function record(event: Event) {
      const element = event.target as HTMLElement
      const role = element.getAttribute('role') ?? ''
      if (!['dialog', 'menu', 'tooltip'].includes(role)) return
      const animations = element.getAnimations()
      for (const animation of animations) {
        animation.pause()
        animation.currentTime = 0
      }
      const style = getComputedStyle(element)
      const isAnimation = event instanceof AnimationEvent
      starts.push({
        role,
        ending: element.hasAttribute('data-ending-style'),
        scale: new DOMMatrix(style.transform).a,
        transform: style.transform,
        opacity: style.opacity,
        duration: parseFloat(isAnimation ? style.animationDuration : style.transitionDuration),
      })
      for (const animation of animations) animation.play()
    }
    document.addEventListener('transitionrun', record, true)
    document.addEventListener('animationstart', record, true)
  })
}

async function startOf(page: Page, role: string, ending = false) {
  const find = () =>
    page.evaluate(
      ({ role, ending }) =>
        (window as unknown as { overlayStarts: Start[] }).overlayStarts.find(
          (start) => start.role === role && start.ending === ending,
        ) ?? null,
      { role, ending },
    )
  await expect.poll(find).not.toBeNull()
  return (await find()) as Start
}

async function originOf(popup: Locator) {
  await expect(popup).toBeVisible()
  await popup.evaluate((element) =>
    Promise.all(element.getAnimations().map((animation) => animation.finished)),
  )
  return popup.evaluate((element) => {
    const [x, y] = getComputedStyle(element).transformOrigin.split(' ').map(parseFloat)
    const box = element.getBoundingClientRect()
    return { x: box.left + x, y: box.top + y, center: box.left + box.width / 2, top: box.top }
  })
}

async function expectOriginOnTrigger(trigger: Locator, popup: Locator, side: 'left' | 'right') {
  const origin = await originOf(popup)
  const anchor = (await trigger.boundingBox()) as NonNullable<
    Awaited<ReturnType<Locator['boundingBox']>>
  >
  expect(origin.x).toBeGreaterThanOrEqual(anchor.x - 1)
  expect(origin.x).toBeLessThanOrEqual(anchor.x + anchor.width + 1)
  expect(origin.y).toBeLessThanOrEqual(origin.top)
  if (side === 'right') expect(origin.x).toBeGreaterThan(origin.center)
  else expect(origin.x).toBeLessThan(origin.center)
}

function insideDialog(page: Page) {
  return page.evaluate(() => Boolean(document.activeElement?.closest('[role="dialog"]')))
}

function userMenuTrigger(page: Page) {
  return page.getByRole('button', { name: /^Menu de / })
}

function groupMenuTrigger(page: Page) {
  return page.getByRole('button', { name: /^Opções do grupo/ })
}

function penaltyHint(page: Page) {
  return page.getByRole('button', { name: 'fase eliminatória' }).first()
}

test.describe('desktop', () => {
  test.use({ viewport: { width: 1280, height: 800 } })

  test('carrega base-ui-overlays só na primeira interação do menu e abre no primeiro clique', async ({
    page,
  }) => {
    const overlayRequests: string[] = []
    page.on('request', (request) => {
      if (/base-ui-overlays|@base-ui/.test(request.url())) overlayRequests.push(request.url())
    })

    await openSignedIn(page, { path: group })
    const trigger = userMenuTrigger(page)
    await expect(trigger).toBeVisible()
    await expect(groupMenuTrigger(page)).toBeVisible()
    expect(overlayRequests).toEqual([])

    await trigger.click()
    const menu = page.getByRole('menu')
    await expect(menu).toBeVisible()
    expect(overlayRequests.length).toBeGreaterThan(0)

    await page.keyboard.press('Escape')
    await expect(menu).toBeHidden()
    await expect(trigger).toBeFocused()
  })

  test('carrega base-ui-overlays só na primeira abertura do modal e abre no primeiro clique', async ({
    page,
  }) => {
    const overlayRequests: string[] = []
    page.on('request', (request) => {
      if (/base-ui-overlays|@base-ui/.test(request.url())) overlayRequests.push(request.url())
    })

    await openSignedIn(page, { path: '/' })
    const trigger = page.getByRole('button', { name: 'Entrar com código' })
    await expect(trigger).toBeVisible()
    expect(overlayRequests).toEqual([])

    await trigger.click()
    const dialog = page.getByRole('dialog', { name: 'Entrar em grupo' })
    await expect(dialog).toBeVisible()
    await expect.poll(() => insideDialog(page)).toBe(true)
    expect(overlayRequests.length).toBeGreaterThan(0)

    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
    await expect(trigger).toBeFocused()
  })

  test('com o chunk base-ui-overlays falhando uma vez, a página recarrega e o modal abre', async ({
    page,
  }) => {
    const pageErrors: Error[] = []
    page.on('pageerror', (error) => pageErrors.push(error))
    let failures = 0
    await page.route(/base-ui-overlays/, async (route) => {
      if (failures === 0) {
        failures++
        await route.abort('failed')
        return
      }
      await route.continue()
    })

    await openSignedIn(page, { path: '/' })
    const trigger = page.getByRole('button', { name: 'Entrar com código' })
    await Promise.all([page.waitForEvent('load'), trigger.click()])
    await expect(page.getByRole('alertdialog')).toHaveCount(0)

    await trigger.click()
    await expect(page.getByRole('dialog', { name: 'Entrar em grupo' })).toBeVisible()
    expect(failures).toBe(1)
    expect(pageErrors).toEqual([])
  })

  test('na falha do chunk depois da recarga, o aviso foca Tentar de novo e Fechar devolve a página', async ({
    page,
  }) => {
    await page.route(/base-ui-overlays/, (route) => route.abort('failed'))
    await openSignedIn(page, { path: '/' })
    const trigger = page.getByRole('button', { name: 'Entrar com código' })
    await Promise.all([page.waitForEvent('load'), trigger.click()])
    await trigger.click()
    const notice = page.getByRole('alertdialog', { name: 'Não foi possível abrir agora.' })
    await expect(notice).toBeVisible()
    await expect(notice.getByRole('button', { name: 'Tentar de novo' })).toBeFocused()
    await notice.getByRole('button', { name: 'Fechar' }).click()
    await expect(notice).toBeHidden()
    await expect(page.locator('[aria-busy="true"]')).toHaveCount(0)
    await expect(trigger).toBeVisible()
  })

  test('Tab fica no modal, Escape fecha e o foco volta ao gatilho', async ({ page }) => {
    await openSignedIn(page, { path: '/' })
    const trigger = page.getByRole('button', { name: 'Entrar com código' })
    await trigger.focus()
    await page.keyboard.press('Enter')
    const dialog = page.getByRole('dialog', { name: 'Entrar em grupo' })
    await expect(dialog).toBeVisible()
    await expect.poll(() => insideDialog(page)).toBe(true)

    for (let index = 0; index < 10; index++) {
      await page.keyboard.press('Tab')
      await expect.poll(() => insideDialog(page)).toBe(true)
    }

    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
    await expect(trigger).toBeFocused()
  })

  test('Escape fecha os dois menus, as setas navegam e o foco volta ao gatilho', async ({
    page,
  }) => {
    await openSignedIn(page, { path: group })
    for (const trigger of [userMenuTrigger(page), groupMenuTrigger(page)]) {
      await trigger.focus()
      await page.keyboard.press('Enter')
      const menu = page.getByRole('menu')
      await expect(menu).toBeVisible()
      const items = menu.locator('[role^="menuitem"]')
      await expect(items.first()).toBeFocused()
      await page.keyboard.press('ArrowDown')
      await expect(items.nth(1)).toBeFocused()

      await page.keyboard.press('Escape')
      await expect(menu).toBeHidden()
      await expect(trigger).toBeFocused()
    }
  })

  test('modal, menus e tooltip começam abaixo da escala final; a saída do modal é mais curta', async ({
    page,
  }) => {
    await openSignedIn(page, { path: group })
    await expect(groupMenuTrigger(page)).toBeVisible()
    await recordStarts(page)

    await userMenuTrigger(page).click()
    const userMenu = page.getByRole('menu')
    const userStart = await startOf(page, 'menu')
    expect(userStart.scale).toBeGreaterThan(0)
    expect(userStart.scale).toBeLessThan(1)
    expect(userStart.opacity).toBe('0')
    await expectOriginOnTrigger(userMenuTrigger(page), userMenu, 'right')
    await page.getByRole('heading', { level: 1 }).click()
    await expect(userMenu).toBeHidden()

    await groupMenuTrigger(page).click()
    await expectOriginOnTrigger(groupMenuTrigger(page), page.getByRole('menu'), 'right')
    await page.getByRole('menuitem', { name: 'Regras do grupo' }).click()

    const dialog = page.getByRole('dialog', { name: 'Regras do grupo' })
    await expect(dialog).toBeVisible()
    const enter = await startOf(page, 'dialog')
    expect(enter.scale).toBeGreaterThan(0)
    expect(enter.scale).toBeLessThan(1)
    expect(enter.opacity).toBe('0')
    await dialog.evaluate((element) =>
      Promise.all(element.getAnimations().map((animation) => animation.finished)),
    )
    await dialog.getByRole('button', { name: 'Fechar' }).click()
    const exit = await startOf(page, 'dialog', true)
    expect(exit.duration).toBeLessThan(enter.duration)
    await expect(dialog).toBeHidden()
    await expect(groupMenuTrigger(page)).toBeFocused()

    await penaltyHint(page).click()
    const tooltip = await startOf(page, 'tooltip')
    expect(tooltip.scale).toBeGreaterThan(0)
    expect(tooltip.scale).toBeLessThan(1)
    expect(tooltip.opacity).toBe('0')
  })

  test('com movimento reduzido, modal, menus e tooltip entram só com opacidade', async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await openSignedIn(page, { path: group })
    await expect(groupMenuTrigger(page)).toBeVisible()
    await recordStarts(page)

    await userMenuTrigger(page).click()
    const menu = await startOf(page, 'menu')
    expect(IDENTITY).toContain(menu.transform)
    expect(menu.opacity).toBe('0')
    await page.getByRole('heading', { level: 1 }).click()
    await expect(page.getByRole('menu')).toBeHidden()

    await groupMenuTrigger(page).click()
    await page.getByRole('menuitem', { name: 'Regras do grupo' }).click()
    const dialog = await startOf(page, 'dialog')
    expect(IDENTITY).toContain(dialog.transform)
    expect(dialog.opacity).toBe('0')
    await page.getByRole('dialog').getByRole('button', { name: 'Fechar' }).click()
    await expect(page.getByRole('dialog')).toBeHidden()

    await penaltyHint(page).click()
    const tooltip = await startOf(page, 'tooltip')
    expect(IDENTITY).toContain(tooltip.transform)
    expect(tooltip.opacity).toBe('0')
  })

  test('o tooltip tem fundo opaco e sem desfoque', async ({ page }) => {
    await openSignedIn(page, { path: group })
    await penaltyHint(page).click()
    const tooltip = page.getByRole('tooltip')
    await expect(tooltip).toBeVisible()
    const look = await tooltip.evaluate((element) => {
      const style = getComputedStyle(element)
      const context = document.createElement('canvas').getContext('2d') as CanvasRenderingContext2D
      context.fillStyle = style.backgroundColor
      context.fillRect(0, 0, 1, 1)
      return { alpha: context.getImageData(0, 0, 1, 1).data[3], filter: style.backdropFilter }
    })
    expect(look).toEqual({ alpha: 255, filter: 'none' })
  })
})

for (const colorScheme of ['light', 'dark'] as const) {
  test(`o item destacado do menu do grupo difere do fundo no tema ${colorScheme}`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme })
    await openSignedIn(page, { path: `${group}?tab=predictions` })
    await page.getByRole('button', { name: /^Opções do grupo/ }).click()
    const menu = page.getByRole('menu')
    const background = (locator: Locator) =>
      locator.evaluate(async (element) => {
        await Promise.all(element.getAnimations().map((animation) => animation.finished))
        return getComputedStyle(element).backgroundColor
      })
    for (const name of ['Regras do grupo', 'Excluir grupo']) {
      const item = page.getByRole('menuitem', { name })
      await item.hover()
      await expect(item).toHaveAttribute('data-highlighted', '')
      expect(await background(item)).not.toBe(await background(menu))
    }
  })
}

test.describe('celular', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })

  test('rolar o modal de palpites até o fim e continuar não rola a página de trás', async ({
    page,
  }) => {
    await openSignedIn(page, { path: `${group}?tab=leaderboard` })
    const row = page.getByTitle('Ver palpites de Rafa')
    await expect(row).toBeVisible()
    await page.evaluate(() => window.scrollTo(0, 120))
    const before = await page.evaluate(() => window.scrollY)
    expect(before).toBeGreaterThan(0)

    await row.tap()
    const dialog = page.getByRole('dialog', { name: 'Palpites de Rafa' })
    await expect(dialog.getByRole('listitem').last()).toBeAttached()
    const box = (await dialog.boundingBox()) as NonNullable<
      Awaited<ReturnType<Locator['boundingBox']>>
    >
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    for (let index = 0; index < 4; index++) {
      await page.mouse.wheel(0, 600)
      await page.waitForTimeout(150)
    }

    const atBottom = await dialog.evaluate((element) => {
      const body = [...element.querySelectorAll<HTMLElement>('*')].find(
        (node) =>
          /auto|scroll/.test(getComputedStyle(node).overflowY) &&
          node.scrollHeight > node.clientHeight,
      )
      return body ? body.scrollTop + body.clientHeight >= body.scrollHeight - 1 : false
    })
    expect(atBottom).toBe(true)
    expect(await page.evaluate(() => window.scrollY)).toBe(before)
  })
})
