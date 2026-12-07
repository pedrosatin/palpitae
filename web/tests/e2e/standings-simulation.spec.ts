import { expect, test } from '@playwright/test'
import { DEMO, openSignedIn } from './support/mockApi.ts'

const groupPath = `/grupos/${DEMO.ownerGroupId}`

for (const width of [320, 390, 1440]) {
  test(`tabela com meus palpites a ${width} px sem rolagem lateral e colunas legíveis`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: width > 1000 ? 900 : 780 })
    await openSignedIn(page, { path: `${groupPath}?tab=standings` })

    const table = page.getByRole('table').first()
    await expect(table).toBeVisible()

    const legend = page.getByRole('list', { name: 'Zonas da classificação' })
    await expect(legend.getByRole('listitem')).toHaveText(['Título', 'G6', 'Z4'])
    await expect(table.getByRole('row').nth(1).getByRole('cell').first()).toHaveText('1 Título')
    await expect(table.getByRole('row').nth(17).getByRole('cell').first()).toHaveText('17 Z4')

    const atualButton = page.getByRole('button', { name: 'Atual' })
    const meusButton = page.getByRole('button', { name: 'Meus palpites' })
    await expect(atualButton).toBeVisible()
    await expect(meusButton).toBeVisible()
    expect((await atualButton.boundingBox())!.height).toBeGreaterThanOrEqual(44)
    expect((await meusButton.boundingBox())!.height).toBeGreaterThanOrEqual(44)

    if (width === 320) {
      expect(
        (await table.locator('tbody td:nth-child(3)').first().boundingBox())!.width,
      ).toBeGreaterThanOrEqual(96)
    }

    await meusButton.click()
    await expect(legend).toBeVisible()
    await expect(table.getByRole('row').nth(6).getByRole('cell').first()).toContainText('6 G6')
    await expect(table.getByRole('row').nth(7).getByRole('cell').first()).not.toContainText('G6')

    const banner = page.getByRole('status').filter({ hasText: 'Simulação' })
    await expect(banner).toBeVisible()
    await expect(banner).toContainText(/Tabela se \d+ jogo/)

    const shortcut = banner.getByRole('link', { name: 'Palpitar' })
    await expect(shortcut).toBeVisible()
    expect((await shortcut.boundingBox())!.height).toBeGreaterThanOrEqual(44)

    const metrics = await table.evaluate((node) => {
      const wrap = node.parentElement as HTMLElement
      const team = node.querySelector('tbody td:nth-child(3)') as HTMLElement
      const position = node.querySelector('tbody td') as HTMLElement
      const stripe = getComputedStyle(position, '::before')
      const headers = [...node.querySelectorAll('thead th')].map((th) => ({
        text: th.textContent?.trim() ?? '',
        visible: getComputedStyle(th).display !== 'none',
      }))
      return {
        pageOverflow: document.documentElement.scrollWidth - window.innerWidth,
        wrapOverflow: wrap.scrollWidth - wrap.clientWidth,
        teamWidth: team.clientWidth,
        stripeWidth: stripe.inlineSize,
        headers,
      }
    })

    expect(metrics.pageOverflow).toBeLessThanOrEqual(0)
    expect(metrics.wrapOverflow).toBe(0)
    expect(metrics.stripeWidth).toBe('3px')
    expect(metrics.teamWidth).toBeGreaterThanOrEqual(width === 320 ? 96 : 120)

    if (width < 680) {
      for (const col of ['P', 'J', 'V', 'E', 'D']) {
        const header = metrics.headers.find((h) => h.text === col)
        expect(header?.visible, `coluna ${col} visível a ${width} px`).toBe(true)
      }
    }

    await atualButton.click()
    await expect(banner).toBeHidden()
  })
}

test('atalho no aviso de cobertura abre a aba Palpitar do mesmo grupo', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 780 })
  await openSignedIn(page, { path: `${groupPath}?tab=standings` })

  await page.getByRole('button', { name: 'Meus palpites' }).click()
  const banner = page.getByRole('status').filter({ hasText: 'Simulação' })
  await expect(banner).toBeVisible()

  await banner.getByRole('link', { name: 'Palpitar' }).click()
  await expect(page).toHaveURL(new RegExp(`${groupPath}$`))
  await expect(
    page.getByTestId('group-tabs').getByRole('link', { name: 'Palpitar' }),
  ).toHaveAttribute('aria-current', 'page')
})
