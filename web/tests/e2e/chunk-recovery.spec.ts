import { expect, test, type Page } from '@playwright/test'
import { DEMO, openSignedIn } from './support/mockApi.ts'

const ROUTE_CHUNK = /\/src\/pages\/GroupDetailPage\/index\.ts/
const OVERLAYS_CHUNK = /\/src\/lib\/base-ui-overlays\.ts/

async function missingAfterDeploy(page: Page, chunk: RegExp, { times }: { times: number }) {
  const served = { missing: 0 }
  await page.route(chunk, async (route) => {
    if (served.missing < times) {
      served.missing++
      await route.fulfill({ status: 404, contentType: 'text/html', body: 'Not found' })
      return
    }
    await route.continue()
  })
  return served
}

function countLoads(page: Page) {
  const loads = { count: 0 }
  page.on('load', () => {
    loads.count++
  })
  return loads
}

async function openGroupFromDashboard(page: Page) {
  await openSignedIn(page, { path: '/' })
  await page.getByRole('link', { name: /^Abrir grupo Resenha da Rodada/ }).click()
}

test.describe('chunk ausente depois de um deploy', () => {
  test('a rota com 404 no chunk recarrega uma vez e abre', async ({ page }) => {
    const pageErrors: Error[] = []
    page.on('pageerror', (error) => pageErrors.push(error))
    const served = await missingAfterDeploy(page, ROUTE_CHUNK, { times: 1 })
    const loads = countLoads(page)

    await openGroupFromDashboard(page)

    await expect(page.getByRole('heading', { level: 1, name: 'Resenha da Rodada' })).toBeVisible()
    await expect(page).toHaveURL(new RegExp(`/grupos/${DEMO.ownerGroupId}`))
    expect(served.missing).toBe(1)
    expect(loads.count).toBe(2)
    await expect(page.getByRole('alert')).toHaveCount(0)
    expect(pageErrors).toEqual([])
  })

  test('com o 404 permanente, recarrega uma vez só e mostra o aviso com Recarregar', async ({
    page,
  }) => {
    const served = await missingAfterDeploy(page, ROUTE_CHUNK, { times: Infinity })
    const loads = countLoads(page)

    await openGroupFromDashboard(page)

    const alert = page
      .getByRole('alert')
      .filter({ hasText: 'Algo deu errado ao mostrar esta página.' })
    await expect(alert).toBeVisible()
    await expect(alert.getByRole('button', { name: 'Recarregar a página' })).toBeVisible()
    await page.waitForTimeout(1000)
    expect(loads.count).toBe(2)
    expect(served.missing).toBe(2)
  })

  test('o base-ui-overlays com 404 recarrega uma vez e o menu abre no toque seguinte', async ({
    page,
  }) => {
    const pageErrors: Error[] = []
    page.on('pageerror', (error) => pageErrors.push(error))
    const served = await missingAfterDeploy(page, OVERLAYS_CHUNK, { times: 1 })
    const loads = countLoads(page)

    await openSignedIn(page, { path: `/grupos/${DEMO.ownerGroupId}` })
    const trigger = page.getByRole('button', { name: /^Opções do grupo/ })
    await Promise.all([page.waitForEvent('load'), trigger.click()])

    await trigger.click()
    await expect(page.getByRole('menu')).toBeVisible()
    expect(served.missing).toBe(1)
    expect(loads.count).toBe(2)
    await expect(page.getByRole('alertdialog')).toHaveCount(0)
    expect(pageErrors).toEqual([])
  })

  test('com o base-ui-overlays sempre em 404, o menu recarrega uma vez e depois avisa', async ({
    page,
  }) => {
    await missingAfterDeploy(page, OVERLAYS_CHUNK, { times: Infinity })
    const loads = countLoads(page)

    await openSignedIn(page, { path: `/grupos/${DEMO.ownerGroupId}` })
    const trigger = page.getByRole('button', { name: /^Opções do grupo/ })
    await Promise.all([page.waitForEvent('load'), trigger.click()])

    await trigger.click()
    const notice = page.getByRole('alertdialog', { name: 'Não foi possível abrir agora.' })
    await expect(notice).toBeVisible()
    await expect(notice.getByRole('button', { name: 'Tentar de novo' })).toBeFocused()
    await page.waitForTimeout(1000)
    expect(loads.count).toBe(2)

    await notice.getByRole('button', { name: 'Fechar' }).click()
    await expect(notice).toBeHidden()
    await expect(trigger).toBeFocused()
  })
})
