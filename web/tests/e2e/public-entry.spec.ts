import { expect, test } from '@playwright/test'

const invitePath = '/convite/ABCD-EF23'
const groupName = 'ResenhadosAmigosdoTrabalhodaRodadaExtraF'

test.use({
  userAgent: 'Mozilla/5.0 (Linux; Android 15; Pixel 8; wv) Chrome/138.0 Mobile Safari/537.36',
  viewport: { width: 320, height: 740 },
})

test('o convite abre em navegador embutido com o bolão e o mesmo link para reabrir', async ({
  page,
}) => {
  await page.route('**/auth/me', (route) => route.fulfill({ status: 401, json: {} }))
  await page.route('**/public/invites/ABCD-EF23', (route) =>
    route.fulfill({
      json: {
        invite: {
          group_name: groupName,
          competition_name: 'Brasileirão',
          member_count: 12,
          admin_name: 'Marina',
          points_exact: 3,
          points_winner: 1,
        },
      },
    }),
  )

  await page.goto(invitePath)
  await expect(page.getByRole('heading', { name: groupName })).toBeVisible()
  await expect(page.getByText('Marina te chamou para o bolão')).toBeVisible()
  await expect(page.getByText(new URL(invitePath, page.url()).href, { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Copiar link' })).toBeVisible()
  await expect(page.getByRole('button', { name: /Entrar com Google/i })).toHaveCount(0)
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
})
