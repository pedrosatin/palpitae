import { expect, test, type Locator, type Page } from '@playwright/test'
import { DEMO, openSignedIn } from './support/mockApi.ts'

const EASE_OUT = 'cubic-bezier(0.23, 1, 0.32, 1)'
const IDENTITY = ['none', 'matrix(1, 0, 0, 1, 0, 0)']

type Motion = {
  type: string
  property: string
  target: string
  easing: string
  opacity: string
  transform: string
}

async function recordMotion(page: Page) {
  await page.evaluate(() => {
    const records: Motion[] = []
    Object.assign(window, { motionRecords: records })
    function describe(element: HTMLElement) {
      if (element.getAttribute('role') === 'dialog') return 'modal'
      if (element.getAttribute('role') === 'presentation') return 'overlay'
      if (element.getAttribute('aria-hidden') === 'true') {
        return `chevron ${element.closest('button')?.textContent?.replace('▾', '').trim()}`
      }
      return element.getAttribute('aria-label') ?? element.tagName
    }
    function record(event: Event) {
      const element = event.target as HTMLElement
      const animations = element.getAnimations()
      for (const animation of animations) {
        animation.pause()
        animation.currentTime = 0
      }
      const style = getComputedStyle(element)
      const isAnimation = event instanceof AnimationEvent
      const property = isAnimation ? 'animation' : (event as TransitionEvent).propertyName
      const curves = (
        isAnimation ? style.animationTimingFunction : style.transitionTimingFunction
      ).split(/,(?![^(]*\))/)
      const index = isAnimation
        ? 0
        : Math.max(0, style.transitionProperty.split(', ').indexOf(property))
      records.push({
        type: event.type,
        property,
        target: describe(element),
        easing: curves[index % curves.length].trim(),
        opacity: style.opacity,
        transform: style.transform,
      })
      for (const animation of animations) animation.finish()
    }
    document.addEventListener('animationstart', record, true)
    document.addEventListener('transitionrun', record, true)
  })
}

function motions(page: Page) {
  return page.evaluate(() => (window as unknown as { motionRecords: Motion[] }).motionRecords)
}

async function settle(page: Page) {
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  )
}

async function motionOf(page: Page, target: string) {
  const find = async () => (await motions(page)).find((m) => m.target.startsWith(target))
  await expect.poll(async () => (await find())?.target).toBeTruthy()
  return (await find()) as Motion
}

function rotation(locator: Locator) {
  return locator.evaluate((element) => {
    const { a, b } = new DOMMatrix(getComputedStyle(element).transform)
    return Math.round((Math.atan2(b, a) * 180) / Math.PI)
  })
}

function greenTint(locator: Locator) {
  return locator.evaluate((element) => {
    for (const animation of element.getAnimations()) animation.finish()
    const layers: string[] = []
    for (let node: Element | null = element; node; node = node.parentElement) {
      layers.unshift(getComputedStyle(node).backgroundColor)
    }
    const context = document.createElement('canvas').getContext('2d') as CanvasRenderingContext2D
    for (const color of ['#000', ...layers]) {
      context.fillStyle = color
      context.fillRect(0, 0, 1, 1)
    }
    const [red, green, blue] = context.getImageData(0, 0, 1, 1).data
    return green - Math.max(red, blue)
  })
}

async function revealPenaltyPicker(page: Page) {
  await openSignedIn(page, { path: `/grupos/${DEMO.ownerGroupId}?tab=predictions` })
  const knockout = page.getByRole('group', { name: /^Mirassol contra Bragantino/ })
  await knockout.getByRole('button', { name: 'Aumentar placar Mirassol' }).tap()
  await recordMotion(page)
  await knockout.getByRole('button', { name: 'Aumentar placar Bragantino' }).tap()
  await expect(knockout.getByRole('radiogroup', { name: 'Quem vence nos pênaltis?' })).toBeVisible()
  return motionOf(page, 'Quem vence nos pênaltis?')
}

async function toggleInvite(page: Page) {
  const toggle = page.getByRole('button', { name: /Convidar membros/ })
  await toggle.tap()
  await settle(page)
  return toggle.locator('[aria-hidden="true"]')
}

async function openCreateGroup(page: Page) {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Próximo prazo' })).toBeVisible()
  await recordMotion(page)
  await page.getByRole('button', { name: 'Criar grupo' }).first().tap()
  return page.getByRole('dialog')
}

async function toggleFinished(page: Page) {
  const toggle = page.getByRole('button', { name: /Encerrados/ })
  await toggle.tap()
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  await settle(page)
  return toggle.locator('[aria-hidden="true"]')
}

test.describe('celular', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })

  test('seletor de pênaltis, chevrons e modal entram com a curva de saída', async ({ page }) => {
    const penalty = await revealPenaltyPicker(page)
    expect(penalty).toMatchObject({ easing: EASE_OUT, opacity: '0' })
    expect(penalty.transform).toBe('matrix(1, 0, 0, 1, -4, 0)')

    await toggleInvite(page)
    expect(await motionOf(page, 'chevron Convidar')).toMatchObject({
      property: 'transform',
      easing: EASE_OUT,
    })

    const dialog = await openCreateGroup(page)
    await expect(dialog.getByRole('heading', { name: 'Criar grupo' })).toBeVisible()
    expect(await motionOf(page, 'overlay')).toMatchObject({ easing: EASE_OUT, opacity: '0' })
    expect(await motionOf(page, 'modal')).toMatchObject({
      easing: EASE_OUT,
      opacity: '0',
      transform: 'matrix(0.96, 0, 0, 0.96, 0, 0)',
    })
    await dialog.getByRole('button', { name: 'Fechar' }).tap()

    await toggleFinished(page)
    expect(await motionOf(page, 'chevron Encerrados')).toMatchObject({
      property: 'transform',
      easing: EASE_OUT,
    })
  })

  test('com movimento reduzido, entradas só com opacidade e chevrons sem giro', async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    const penalty = await revealPenaltyPicker(page)
    expect(penalty.opacity).toBe('0')
    expect(IDENTITY).toContain(penalty.transform)

    const inviteChevron = await toggleInvite(page)
    expect(await rotation(inviteChevron)).toBe(0)
    expect((await motions(page)).filter((m) => m.target === 'chevron Convidar')).toEqual([])

    const dialog = await openCreateGroup(page)
    await expect(dialog.getByRole('heading', { name: 'Criar grupo' })).toBeVisible()
    const modal = await motionOf(page, 'modal')
    expect(modal.opacity).toBe('0')
    expect(IDENTITY).toContain(modal.transform)
    await dialog.getByRole('button', { name: 'Fechar' }).tap()

    const finishedChevron = await toggleFinished(page)
    expect(await rotation(finishedChevron)).toBe(-90)
    const chevrons = (await motions(page)).filter((m) => m.target.startsWith('chevron'))
    expect(chevrons).toEqual([])
  })

  test('a opção de visibilidade marcada ganha o tom do primário', async ({ page }) => {
    await openSignedIn(page)
    const dialog = await openCreateGroup(page)
    const hidden = dialog.getByRole('button', { name: /Oculto até o jogo começar/ })
    const visible = dialog.getByRole('button', { name: /Sempre visível/ })
    await visible.tap()
    await expect(visible).toHaveAttribute('aria-pressed', 'true')
    await expect(hidden).toHaveAttribute('aria-pressed', 'false')
    expect(await greenTint(visible)).toBeGreaterThanOrEqual(15)
    expect(await greenTint(hidden)).toBeLessThanOrEqual(2)
  })
})

test('com movimento reduzido, o banner de prazo mantém a troca de cor', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await openSignedIn(page)
  const action = page
    .getByRole('region', { name: 'Próximo prazo' })
    .getByRole('link', { name: /^Palpitar em/ })
  await expect(action).toBeVisible()
  await recordMotion(page)
  await action.hover()
  await expect
    .poll(async () => (await motions(page)).map((m) => m.property))
    .toContain('background-color')
})
