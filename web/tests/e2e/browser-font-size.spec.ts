import { chromium, expect, test, type Page } from '@playwright/test'
import { DEMO, mockApi } from './support/mockApi.ts'

const group = `/grupos/${DEMO.ownerGroupId}`
const SCREENS: Record<string, { path: string; ready: (page: Page) => ReturnType<Page['getByText']> }> = {
  painel: { path: '/', ready: (page) => page.getByRole('heading', { name: 'Seus grupos' }) },
  palpitar: {
    path: `${group}?tab=predictions`,
    ready: (page) => page.getByRole('group', { name: / contra / }).first(),
  },
  grupo: {
    path: `${group}?tab=group-picks`,
    ready: (page) => page.getByText('Lembrar no WhatsApp'),
  },
  ranking: {
    path: `${group}?tab=leaderboard`,
    ready: (page) => page.getByRole('button', { name: /^Ver palpites de/ }).first(),
  },
  tabela: {
    path: `${group}?tab=standings`,
    ready: (page) => page.getByRole('button', { name: 'Simular' }),
  },
  configurações: {
    path: '/configuracoes',
    ready: (page) => page.getByRole('heading', { name: 'Configurações' }),
  },
}

for (const font of [20, 24]) {
  for (const width of [320, 390, 1280]) {
    test(`letra do navegador em ${font} px a ${width} px: cresce, cabe e mantém os nomes`, async ({
      baseURL,
    }) => {
      const browser = await chromium.launch({ args: [`--blink-settings=defaultFontSize=${font}`] })
      const touch = width < 900
      const page = await browser.newPage({
        baseURL,
        viewport: { width, height: 844 },
        isMobile: touch,
        hasTouch: touch,
      })
      await mockApi(page)
      for (const [name, { path, ready }] of Object.entries(SCREENS)) {
        await page.goto(path)
        await expect(ready(page), name).toBeVisible()
        const { root, overflow } = await page.evaluate(() => ({
          root: getComputedStyle(document.documentElement).fontSize,
          overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        }))
        expect(root, name).toBe(`${font}px`)
        expect(overflow, name).toBeLessThanOrEqual(0)
        if (name === 'ranking') await expectReadable(page, '[class*="_displayName_"]', font * 2)
        if (name === 'tabela') await expect(page.getByRole('row').nth(1)).toBeVisible()
        if (name === 'tabela') await expectReadable(page, 'td[class*="_colTeam_"]', font * 4)
        if (name === 'palpitar') await expectApart(page)
      }
      await browser.close()
    })
  }
}

async function expectReadable(page: Page, selector: string, minimum: number) {
  const names = await page.locator(selector).evaluateAll((elements) =>
    elements.map((element) => ({
      width: element.clientWidth,
      cut: element.scrollWidth > element.clientWidth,
    })),
  )
  expect(names.length).toBeGreaterThan(0)
  expect(names.filter(({ width, cut }) => width === 0 || (cut && width < minimum))).toEqual([])
}

async function expectApart(page: Page) {
  const rows = page.locator('[class*="_inputRow_"]')
  await expect(rows).not.toHaveCount(0)
  const overlaps = await rows.evaluateAll(
    (elements) =>
      elements.filter((row) => {
        const boxes = [...row.children].map((child) => child.getBoundingClientRect())
        return boxes.some((a, i) =>
          boxes
            .slice(i + 1)
            .some(
              (b) =>
                a.right > b.left + 1 &&
                b.right > a.left + 1 &&
                a.bottom > b.top + 1 &&
                b.bottom > a.top + 1,
            ),
        )
      }).length,
  )
  expect(overlaps).toBe(0)
}
