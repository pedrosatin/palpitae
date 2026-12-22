import { readFile } from 'node:fs/promises'
import { expect, test, type Download, type Page, type TestInfo } from '@playwright/test'
import { DEMO, openSignedIn } from './support/mockApi.ts'

test.use({ viewport: { width: 320, height: 740 }, isMobile: true, hasTouch: true })

const ranking = `/grupos/${DEMO.ownerGroupId}?tab=leaderboard`

async function expectFits(page: Page) {
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
    .toBeLessThanOrEqual(320)
}

async function expectCardPng(download: Download, testInfo: TestInfo, name: string) {
  const capture = testInfo.outputPath(name)
  await download.saveAs(capture)
  const png = await readFile(capture)
  expect(png.subarray(1, 4).toString()).toBe('PNG')
  expect(png.readUInt32BE(16)).toBe(1080)
  expect(png.readUInt32BE(20)).toBe(1350)
  await testInfo.attach(name, { path: capture, contentType: 'image/png' })
}

test('recorte do mês e do turno → compartilhar ranking → PNG do card a 320 px', async ({
  page,
  context,
}, testInfo) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await openSignedIn(page, { path: ranking })

  const nav = page.getByRole('group', { name: 'Recorte do ranking' })
  await expect(nav).toBeVisible()
  await expect(page.getByRole('button', { name: 'Compartilhar ranking' })).toHaveCount(0)

  await nav.getByRole('button', { name: 'Mês' }).tap()
  await expect(page.getByRole('combobox', { name: 'Mês do recorte' })).toHaveValue('2026-11')
  const share = page.getByRole('button', { name: 'Compartilhar ranking' })
  await expect(share).toBeVisible()
  const box = await share.boundingBox()
  expect(box?.height ?? 0).toBeGreaterThanOrEqual(44)
  await expectFits(page)

  const monthDownload = page.waitForEvent('download')
  await share.tap()
  const month = await monthDownload
  expect(month.suggestedFilename()).toBe('palpitae-ranking-novembro-2026.png')
  await expectCardPng(month, testInfo, 'ranking-mes.png')
  await expect(page.getByRole('status').filter({ hasText: 'Imagem baixada' })).toBeVisible()
  await expectFits(page)

  await nav.getByRole('button', { name: 'Turno' }).tap()
  await expect(page.getByText('Pontos das rodadas 11 a 20.')).toBeVisible()
  const turnoDownload = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Compartilhar ranking' }).tap()
  const turno = await turnoDownload
  expect(turno.suggestedFilename()).toBe('palpitae-ranking-2-turno.png')
  await expectCardPng(turno, testInfo, 'ranking-turno.png')
  await expectFits(page)
})
