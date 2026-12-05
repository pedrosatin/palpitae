import { expect, test } from '@playwright/test'
import { DEMO, openSignedIn } from './support/mockApi.ts'

test.use({ viewport: { width: 320, height: 740 }, isMobile: true, hasTouch: true })

test('barra compacta, convite sob demanda e pedidos no menu a 320 px', async ({
  page,
  context,
}) => {
  const requests: string[] = []
  page.on('request', (request) => requests.push(request.url()))
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await openSignedIn(page, { path: `/grupos/${DEMO.ownerGroupId}` })

  const banner = page.getByRole('banner')
  const tabs = banner.getByRole('navigation', { name: 'Abas do grupo' })
  const invite = banner.getByRole('button', { name: 'Convidar' })
  await expect(banner.getByRole('link', { name: 'Palpitaê: voltar aos grupos' })).toHaveAttribute(
    'href',
    '/',
  )
  await expect(tabs.getByRole('link')).toHaveText(['Palpitar', 'Ranking', 'Grupo', 'Tabela'])
  expect(await tabs.evaluate((node) => node.scrollWidth - node.clientWidth)).toBe(0)
  for (const control of await banner.locator('a, button:visible').all()) {
    const bounds = await control.boundingBox()
    expect(bounds?.height).toBeGreaterThanOrEqual(44)
    expect(bounds?.width).toBeGreaterThanOrEqual(44)
  }
  const roundSelector = page.getByRole('button', { name: 'Rodada anterior' })
  await expect(roundSelector).toBeVisible()
  expect((await roundSelector.boundingBox())?.y).toBeLessThanOrEqual(215)
  expect(requests.some((url) => url.includes('GroupInviteDialog'))).toBe(false)

  await invite.tap()
  const dialog = page.getByRole('dialog', { name: 'Convidar membros' })
  await expect(dialog).toBeVisible()
  expect(requests.some((url) => url.includes('GroupInviteDialog'))).toBe(true)
  const clipboard = () => page.evaluate(() => navigator.clipboard.readText())

  await dialog.getByRole('button', { name: 'Copiar', exact: true }).tap()
  expect(await clipboard()).toBe('RESENHA9')
  await dialog.getByRole('button', { name: 'Copiar link', exact: true }).first().tap()
  expect(await clipboard()).toContain('/convite/RESENHA9')
  await dialog.getByTestId('group-link-section').getByRole('button', { name: 'Copiar link' }).tap()
  expect(await clipboard()).toContain('/grupo/demo-resenha')
  await expect(dialog.getByRole('button', { name: /WhatsApp/i }).first()).toBeVisible()
  await page.route(`**/groups/${DEMO.ownerGroupId}/invite/rotate`, (route) =>
    route.fulfill({ json: { invite_code: 'NOVO1234' } }),
  )
  await dialog.getByRole('button', { name: 'Trocar código' }).tap()
  const confirmation = page.getByRole('dialog', { name: 'Trocar código de convite' })
  await confirmation.getByRole('button', { name: 'Trocar código' }).tap()
  await expect(confirmation).toBeHidden()
  await expect(dialog.getByText('NOVO1234', { exact: true })).toBeVisible()

  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(invite).toBeFocused()

  await banner.getByRole('button', { name: /2 pedidos pendentes/ }).tap()
  await page.getByRole('menuitem', { name: /^Membros/ }).tap()
  await expect(page).toHaveURL(/tab=members/)
  await expect(page.getByRole('heading', { name: 'Pedidos pendentes (2)' })).toBeVisible()
  await page.getByRole('button', { name: 'Aprovar' }).first().tap()
  await expect(banner.getByRole('button', { name: /1 pedido pendente/ })).toBeVisible()
  const reject = page.getByRole('button', { name: 'Recusar' })
  await expect(reject).toHaveCount(1)
  await reject.tap()
  await expect(banner.getByRole('button', { name: 'Opções do grupo', exact: true })).toBeVisible()
})

test.describe('no computador', () => {
  test.use({ viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false })

  for (const colorScheme of ['light', 'dark'] as const) {
    test(`o avatar da barra do grupo tem as cores do avatar do painel no tema ${colorScheme}`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme })
      const look = () =>
        page
          .getByRole('banner')
          .getByRole('button', { name: /^Menu de / })
          .locator('span[aria-hidden="true"]')
          .first()
          .evaluate((element) => {
            const style = getComputedStyle(element)
            return [style.backgroundColor, style.color, style.width, style.height]
          })
      await openSignedIn(page)
      await expect(page.getByRole('button', { name: /^Menu de / })).toBeVisible()
      const dashboard = await look()

      await page.goto(`/grupos/${DEMO.ownerGroupId}`)
      await expect(page.getByRole('link', { name: 'Palpitar' })).toBeVisible()
      expect(await look()).toEqual(dashboard)
    })
  }
})
