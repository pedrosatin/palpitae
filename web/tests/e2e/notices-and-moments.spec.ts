import { expect, test } from '@playwright/test'
import { DEMO, openSignedIn } from './support/mockApi.ts'

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

test.describe('Avisos, seções recolhíveis e momentos únicos', () => {
  test('saída de "Você entrou em X" move o cabeçalho em etapas e desmonta ao fim', async ({
    page,
  }) => {
    await openSignedIn(page, { path: '/', latencyMs: 50 })
    await page.getByRole('button', { name: 'Entrar em grupo' }).click()
    const dialog = page.getByRole('dialog', { name: 'Entrar em grupo' })
    await dialog.locator('#invite-code').fill(DEMO.inviteCode)
    await dialog.getByRole('button', { name: 'Entrar', exact: true }).click()

    const notice = page.getByRole('status').filter({ hasText: 'Você entrou em Futebol de Domingo' })
    await expect(notice).toBeVisible()
    await expect(page.getByRole('heading', { level: 1, name: 'Futebol de Domingo' })).toBeVisible()

    await page.waitForTimeout(5300)

    const result = await page.evaluate(
      () =>
        new Promise<{ startTop: number; endTop: number; intermediates: number[] }>((resolve) => {
          const header = document.querySelector('h1')!
          const startTop = header.getBoundingClientRect().top
          const samples: number[] = []
          const deadline = performance.now() + 2500

          function tick() {
            const top = Math.round(header.getBoundingClientRect().top * 10) / 10
            samples.push(top)
            const stillPresent = Array.from(document.querySelectorAll('[role="status"]')).some(
              (el) => el.textContent?.includes('Você entrou em Futebol de Domingo'),
            )
            if (!stillPresent || performance.now() > deadline) {
              const endTop = Math.round(header.getBoundingClientRect().top * 10) / 10
              const min = Math.min(startTop, endTop)
              const max = Math.max(startTop, endTop)
              const uniqueIntermediates = [
                ...new Set(samples.filter((value) => value > min + 1 && value < max - 1)),
              ]
              resolve({ startTop, endTop, intermediates: uniqueIntermediates })
              return
            }
            requestAnimationFrame(tick)
          }

          requestAnimationFrame(tick)
        }),
    )

    expect(result.endTop).toBeLessThan(result.startTop - 20)
    expect(result.intermediates.length).toBeGreaterThanOrEqual(3)
    await expect(notice).toHaveCount(0)
  })

  test('com movimento reduzido, avisos e seções não transitam altura, só opacidade', async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await openSignedIn(page, { path: '/configuracoes', latencyMs: 50 })

    const toggle = page.locator('input[type="checkbox"]:not([disabled])')
    await expect(toggle).toBeVisible()
    await toggle.click()
    await page.getByRole('button', { name: 'Confirmar' }).click()

    const status = page.getByRole('status').filter({ hasText: 'Configuração salva com sucesso.' })
    await expect(status).toBeVisible()

    const noticeTransition = await status.evaluate((el) => {
      const collapse = el.parentElement!.parentElement!
      return getComputedStyle(collapse).transitionProperty
    })
    expect(noticeTransition).toBe('opacity')

    await page.goto('/')
    const finishedToggle = page.getByRole('button', { name: /Encerrados/i })
    await expect(finishedToggle).toBeVisible()

    const sectionCheck = await finishedToggle.evaluate((button) => {
      const collapse = button.nextElementSibling as HTMLElement
      const transitionProperty = getComputedStyle(collapse).transitionProperty
      button.click()
      const animatedProps = collapse
        .getAnimations()
        .map((animation) => (animation as CSSTransition).transitionProperty)
      return { transitionProperty, animatedProps }
    })

    expect(sectionCheck.transitionProperty).toBe('opacity')
    expect(sectionCheck.animatedProps).not.toContain('height')

    await page.goto(`/grupos/${DEMO.ownerGroupId}`)
    const inviteToggle = page.getByRole('button', { name: /Convidar membros/i })
    await expect(inviteToggle).toBeVisible()
    const inviteTransition = await inviteToggle.evaluate((button) => {
      const id = button.getAttribute('aria-controls')!
      const collapse = document.getElementById(id)!
      return getComputedStyle(collapse).transitionProperty
    })
    expect(inviteTransition).toBe('opacity')
  })

  test('Grupo criado: CTA responde no primeiro quadro e sequência termina em até 300 ms', async ({
    page,
  }) => {
    await openSignedIn(page, { path: '/', latencyMs: 50 })
    await page.evaluate(() => {
      const opened: string[] = []
      Object.assign(window, { openedUrls: opened })
      window.open = ((url?: string | URL) => {
        opened.push(String(url ?? ''))
        return null
      }) as typeof window.open
    })

    await page.getByRole('button', { name: 'Criar grupo' }).first().click()
    const dialog = page.getByRole('dialog', { name: 'Criar grupo' })
    await expect(dialog).toBeVisible()
    await dialog.locator('#group-name').fill('Os Craques do Bairro')
    await dialog.getByRole('button', { name: 'Criar grupo', exact: true }).click()

    await expect(dialog.getByRole('heading', { name: 'Grupo criado!' })).toBeVisible()

    const check = await dialog.evaluate((el) => {
      const animations = el.getAnimations({ subtree: true })
      const timings = animations.map((animation) => {
        const timing = animation.effect?.getComputedTiming()
        const delay = Number(timing?.delay ?? 0)
        const duration = Number(timing?.duration ?? 0)
        return { delay, duration, end: delay + duration }
      })
      const cta = Array.from(el.querySelectorAll('button')).find((btn) =>
        btn.textContent?.includes('Chamar a galera no WhatsApp'),
      )
      const ctaStyle = cta ? getComputedStyle(cta) : null
      cta?.click()
      return {
        timings,
        maxEnd: Math.max(0, ...timings.map((item) => item.end)),
        ctaPointerEvents: ctaStyle?.pointerEvents ?? null,
        openedCount: (window as unknown as { openedUrls: string[] }).openedUrls.length,
      }
    })

    expect(check.timings.length).toBeGreaterThanOrEqual(4)
    expect(check.maxEnd).toBeLessThanOrEqual(300)
    expect(check.ctaPointerEvents).not.toBe('none')
    expect(check.openedCount).toBe(1)
  })

  test('aprovar pedido de entrada remove a linha e sobe a seguinte com transição', async ({
    page,
  }) => {
    await openSignedIn(page, { path: `/grupos/${DEMO.ownerGroupId}?tab=members`, latencyMs: 50 })
    const list = page.getByTestId('join-requests-list')
    await expect(list.getByText('Luiza')).toBeVisible()
    await expect(list.getByText('Davi')).toBeVisible()

    const motion = await list.evaluate(
      (section) =>
        new Promise<{ startTop: number; endTop: number; intermediates: number[] }>((resolve) => {
          const rows = Array.from(section.querySelectorAll('li'))
          const secondRow = rows[1]
          const startTop = secondRow.getBoundingClientRect().top
          const samples: number[] = []
          const approveBtn = rows[0].querySelectorAll('button')[1]
          approveBtn.click()
          const deadline = performance.now() + 1500

          function tick() {
            const top = Math.round(secondRow.getBoundingClientRect().top * 10) / 10
            samples.push(top)
            const firstStillExists = section.textContent?.includes('Luiza') ?? false
            if (!firstStillExists || performance.now() > deadline) {
              const endTop = Math.round(secondRow.getBoundingClientRect().top * 10) / 10
              const min = Math.min(startTop, endTop)
              const max = Math.max(startTop, endTop)
              const intermediates = [
                ...new Set(samples.filter((value) => value > min + 1 && value < max - 1)),
              ]
              resolve({ startTop, endTop, intermediates })
              return
            }
            requestAnimationFrame(tick)
          }

          requestAnimationFrame(tick)
        }),
    )

    expect(motion.endTop).toBeLessThan(motion.startTop - 20)
    expect(motion.intermediates.length).toBeGreaterThanOrEqual(2)
    await expect(list.getByText('Luiza')).toHaveCount(0)
    await expect(list.getByText('Davi')).toBeVisible()
  })

  test('Encerrados reaberto no meio da saída continua de onde estava sem zerar', async ({
    page,
  }) => {
    await openSignedIn(page, { path: '/', latencyMs: 50 })
    const toggle = page.getByRole('button', { name: /Encerrados/i })
    await expect(toggle).toBeVisible()

    const result = await toggle.evaluate(
      (button) =>
        new Promise<{
          fullHeight: number
          midHeight: number
          minAfterReopen: number
          finalHeight: number
        }>((resolve) => {
          const collapse = button.nextElementSibling as HTMLElement
          const fullHeight = collapse.getBoundingClientRect().height
          button.click()

          setTimeout(() => {
            const midHeight = collapse.getBoundingClientRect().height
            button.click()
            const afterSamples: number[] = []
            const until = performance.now() + 350

            function sample() {
              afterSamples.push(collapse.getBoundingClientRect().height)
              if (performance.now() < until) {
                requestAnimationFrame(sample)
                return
              }
              resolve({
                fullHeight,
                midHeight,
                minAfterReopen: Math.min(...afterSamples),
                finalHeight: collapse.getBoundingClientRect().height,
              })
            }

            requestAnimationFrame(sample)
          }, 90)
        }),
    )

    expect(result.midHeight).toBeGreaterThan(5)
    expect(result.midHeight).toBeLessThan(result.fullHeight - 5)
    expect(result.minAfterReopen).toBeGreaterThan(5)
    expect(result.minAfterReopen).toBeGreaterThanOrEqual(result.midHeight - 15)
    expect(Math.abs(result.finalHeight - result.fullHeight)).toBeLessThan(2)
  })

  test('aviso e sucesso com nome longo sem espaços não estouram a 320 px', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 })
    await openSignedIn(page, { path: '/', dataset: 'worst-case', latencyMs: 50 })

    await page.getByRole('button', { name: 'Criar grupo' }).first().click()
    const dialog = page.getByRole('dialog', { name: 'Criar grupo' })
    await dialog.locator('#group-name').fill('#BolãoDosCriasRumoAoHexa2026!!')
    await dialog.getByRole('button', { name: 'Criar grupo', exact: true }).click()

    await expect(dialog.getByText('Grupo criado!')).toBeVisible()
    await expect(dialog.getByText('#BolãoDosCriasRumoAoHexa2026!!')).toBeVisible()

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    )
    expect(overflow).toBeLessThanOrEqual(0)
  })

  test('linhas de replicação na barra Salvar todos atualizam o respiro inferior', async ({
    page,
  }) => {
    await openSignedIn(page, { path: `/grupos/${DEMO.ownerGroupId}?tab=predictions`, latencyMs: 50 })
    const replicateToggle = page.getByLabel(/Aplicar também em/)
    await expect(replicateToggle).toBeVisible()

    const root = page.locator('[data-save-all-bar]').locator('..')
    const beforePadding = await root.evaluate((el) => parseFloat(getComputedStyle(el).paddingBottom))

    await replicateToggle.check()
    const first = page.getByRole('group', { name: /^Flamengo contra Palmeiras/ })
    await first.getByRole('button', { name: 'Aumentar placar Flamengo' }).click()
    await first.getByRole('button', { name: 'Aumentar placar Palmeiras' }).click()
    await first.getByRole('button', { name: 'Salvar', exact: true }).click()

    await expect(page.locator('[aria-live="polite"]').getByText(/Salvo em/)).toHaveCount(1)

    const second = page.getByRole('group', { name: /^Botafogo contra Fluminense/ })
    await second.getByRole('button', { name: 'Aumentar placar Botafogo' }).click()
    await second.getByRole('button', { name: 'Atualizar', exact: true }).click()

    await expect(page.locator('[aria-live="polite"]').getByText(/Salvo em/)).toHaveCount(2)
    await page.waitForTimeout(300)

    const afterPadding = await root.evaluate((el) => parseFloat(getComputedStyle(el).paddingBottom))
    const barHeight = await page
      .locator('[data-save-all-bar]')
      .evaluate((el) => el.getBoundingClientRect().height)

    expect(afterPadding).toBeGreaterThanOrEqual(barHeight)
    expect(afterPadding).toBeGreaterThan(beforePadding)
  })
})
