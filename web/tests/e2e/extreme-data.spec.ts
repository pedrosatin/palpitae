import { expect, test, type Locator, type Page } from '@playwright/test'
import { DEMO, openSignedIn } from './support/mockApi.ts'
import { WORST_PEOPLE, WORST_TEAMS } from './support/extremeData.ts'

test.use({ viewport: { width: 320, height: 568 }, isMobile: true, hasTouch: true })

const group = `/grupos/${DEMO.ownerGroupId}`

async function expectNoSideScroll(page: Page) {
  const { scrollWidth, clientWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }))
  expect(scrollWidth).toBe(clientWidth)
}

async function expectInside(container: Locator) {
  const { scrollWidth, clientWidth } = await container.evaluate((element) => ({
    scrollWidth: element.scrollWidth,
    clientWidth: element.clientWidth,
  }))
  expect(scrollWidth).toBeLessThanOrEqual(clientWidth)
}

async function expectWithin(child: Locator, parent: Locator) {
  const [inner, outer] = await Promise.all([child.boundingBox(), parent.boundingBox()])
  expect(inner && outer && inner.x + inner.width <= outer.x + outer.width).toBe(true)
}

test('pior caso a 320 px: nenhuma tela rola para o lado', async ({ page }) => {
  const [self, christopher, family] = WORST_PEOPLE.map(({ value }) => value)
  const [home, away] = WORST_TEAMS.map(({ value: [name] }) => name)

  await openSignedIn(page, { path: '/', dataset: 'worst-case' })
  await expect(page.getByRole('heading', { name: 'Em andamento' })).toBeVisible()
  await expect(page.getByText('Encerrados')).toBeVisible()
  await expectNoSideScroll(page)

  await page.goto(`${group}?tab=predictions`)
  const card = page.getByRole('group', { name: new RegExp(`^${home} contra ${away}`) })
  await expect(card).toBeVisible()
  await expect(card.getByTitle(home)).toBeVisible()
  await expect(card.getByTitle(away)).toBeVisible()
  await expectNoSideScroll(page)

  await page.goto(`${group}?tab=leaderboard`)
  const row = page.getByTitle(`Ver palpites de ${self}`)
  await expect(row.getByText('improvável')).toBeVisible()
  await expect(row.getByRole('cell', { name: '3800' })).toBeInViewport()
  await expectInside(page.getByRole('table').locator('xpath=..'))
  await expectNoSideScroll(page)

  await page.goto(`${group}?tab=group-picks`)
  await expect(page.getByText('14 de 50 palpitaram')).toBeVisible()
  await expect(page.getByText('CM', { exact: true })).toHaveAttribute('title', christopher)
  await expect(page.getByText(/^👨‍👩‍👧‍👦S$/u)).toHaveAttribute('title', family)
  const you = page.getByText('(você)').first()
  await expectWithin(you, you.locator('xpath=ancestor::li[1]'))
  await expectNoSideScroll(page)

  await page.goto(`${group}?tab=members`)
  await expect(page.getByRole('heading', { name: 'Pedidos pendentes (3)' })).toBeVisible()
  await expect(page.getByText('50 membros neste grupo')).toBeVisible()
  await expect(page.getByTitle(christopher)).toBeVisible()
  const menu = page.getByRole('button', { name: `Menu de ${self}` })
  await expect(menu.locator('[aria-hidden="true"]').first()).toHaveText('👩🏽‍💻')
  await expectNoSideScroll(page)
})

test('um de cada: textos no singular', async ({ page }) => {
  await openSignedIn(page, { path: '/', dataset: 'one' })
  await expect(page.getByRole('link', { name: /^Abrir grupo Resenha da Rodada/ })).toBeVisible()
  await expectNoSideScroll(page)

  await page.goto(`${group}?tab=group-picks`)
  await expect(page.getByText('1 de 1 palpitou')).toBeVisible()
  await expect(page.getByText(/Todo mundo palpitou/)).toBeVisible()
  await expectNoSideScroll(page)

  await page.goto(`${group}?tab=members`)
  await expect(page.getByRole('heading', { name: 'Pedidos pendentes (1)' })).toBeVisible()
  await expect(page.getByText('1 membro neste grupo')).toBeVisible()
  await expectNoSideScroll(page)
})

test('listas vazias: estados vazios sem quebra', async ({ page }) => {
  await openSignedIn(page, { path: '/', dataset: 'empty' })
  await expect(page.getByRole('heading', { name: 'Nenhum grupo ainda' })).toBeVisible()
  await expectNoSideScroll(page)

  for (const tab of ['predictions', 'group-picks']) {
    await page.goto(`${group}?tab=${tab}`)
    await expect(page.getByText('Nenhum jogo encontrado para esta competição.')).toBeVisible()
    await expectNoSideScroll(page)
  }

  await page.goto(`${group}?tab=leaderboard`)
  await expect(page.getByTitle('Ver palpites de Marina')).toBeVisible()
  await expectNoSideScroll(page)

  await page.goto(`${group}?tab=members`)
  await expect(page.getByText('1 membro neste grupo')).toBeVisible()
  await expect(page.getByRole('heading', { name: /Pedidos pendentes/ })).toHaveCount(0)
  await expectNoSideScroll(page)
})
