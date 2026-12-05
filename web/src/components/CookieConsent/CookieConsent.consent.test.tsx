// @vitest-environment-options {"url":"https://app.palpitae.test"}
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../config', () => ({ config: { gaMeasurementId: 'G-TEST123' } }))

const KEY = 'palpitae:analytics-consent'

async function load() {
  const ga = await import('../../analytics/ga')
  const { default: CookieConsent } = await import('./CookieConsent')
  ga.initGa()
  window.dataLayer.length = 0
  return { ga, CookieConsent }
}

function hits() {
  return window.dataLayer.map((entry) => Array.from(entry as ArrayLike<unknown>))
}

beforeEach(() => {
  vi.spyOn(document, 'readyState', 'get').mockReturnValue('loading')
})

afterEach(() => {
  localStorage.clear()
  vi.resetModules()
  vi.restoreAllMocks()
})

describe('CookieConsent com o GA real', () => {
  it('dá aos dois botões o mesmo estilo e passa o foco de um para o outro pelo teclado', async () => {
    const { CookieConsent } = await load()
    render(<CookieConsent />)
    const banner = screen.getByRole('dialog', { name: 'Aviso de cookies' })
    const reject = within(banner).getByRole('button', { name: 'Recusar' })
    const accept = within(banner).getByRole('button', { name: 'Aceitar' })
    expect(reject.className).not.toBe('')
    expect(reject.className).toBe(accept.className)
    reject.focus()
    await userEvent.tab()
    expect(accept).toHaveFocus()
    await userEvent.tab({ shift: true })
    expect(reject).toHaveFocus()
  })

  it('recusar persiste a recusa e bloqueia evento e page_view, também na visita seguinte', async () => {
    const first = await load()
    const view = render(<first.CookieConsent />)
    screen.getByRole('button', { name: 'Recusar' }).focus()
    await userEvent.keyboard('{Enter}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(localStorage.getItem(KEY)).toMatch(/^denied:\d+$/)
    expect(window['ga-disable-G-TEST123']).toBe(true)
    expect(hits()).toEqual([['consent', 'update', { analytics_storage: 'denied' }]])
    first.ga.trackEvent('click_predictions_salvar_todos', { count: 1, round: '1' })
    first.ga.trackPageView({ page_location: 'https://app.palpitae.test/', page_title: 'Início' }, '')
    expect(hits().filter(([kind]) => kind === 'event')).toEqual([])
    view.unmount()

    vi.resetModules()
    const next = await load()
    render(<next.CookieConsent />)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(window['ga-disable-G-TEST123']).toBe(true)
    next.ga.trackEvent('click_predictions_salvar_todos', { count: 1, round: '1' })
    expect(hits().filter(([kind]) => kind === 'event')).toEqual([])
  })

  it('aceitar libera eventos e revogar pelas preferências volta a bloquear', async () => {
    const { ga, CookieConsent } = await load()
    render(<CookieConsent />)
    await userEvent.click(screen.getByRole('button', { name: 'Aceitar' }))
    expect(localStorage.getItem(KEY)).toBe('granted')
    expect(window['ga-disable-G-TEST123']).toBe(false)
    ga.trackEvent('click_predictions_salvar_todos', { count: 1, round: '1' })
    expect(hits().at(-1)).toEqual(['event', 'click_predictions_salvar_todos', { count: 1, round: '1' }])

    const preferences = screen.getByRole('button', { name: 'Preferências de cookies' })
    await userEvent.click(preferences)
    const reject = screen.getByRole('button', { name: 'Recusar' })
    expect(reject).toHaveFocus()
    await userEvent.keyboard('{Enter}')
    expect(preferences).toHaveFocus()
    expect(localStorage.getItem(KEY)).toMatch(/^denied:\d+$/)
    expect(hits().at(-1)).toEqual(['consent', 'update', { analytics_storage: 'denied' }])
    const before = hits().length
    ga.trackEvent('click_predictions_salvar_todos', { count: 2, round: '2' })
    expect(hits()).toHaveLength(before)
  })
})
