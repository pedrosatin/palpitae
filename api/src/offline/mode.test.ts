import { describe, expect, it, vi } from 'vitest'
import { ExternalCallBlockedError, isOfflineMode, offlineFetch } from './mode'

describe('offlineFetch', () => {
  it.each([
    'https://api.football-data.org/v4/competitions/BSA/matches',
    'https://site.api.espn.com/apis/site/v2/sports/soccer/bra.1/scoreboard',
    'https://api.resend.com/emails',
    'https://api.mailjet.com/v3.1/send',
    'https://wikimedia.org/api/rest_v1/metrics/pageviews',
    'https://api.cloudflare.com/client/v4/graphql',
  ])('recusa %s sem chamar a rede', async (url) => {
    const original = vi.fn<typeof fetch>()
    const guarded = offlineFetch(original)

    await expect(guarded(url)).rejects.toBeInstanceOf(ExternalCallBlockedError)
    await expect(guarded(new Request(url, { method: 'POST' }))).rejects.toBeInstanceOf(
      ExternalCallBlockedError,
    )
    expect(original).not.toHaveBeenCalled()
  })

  it('deixa passar o login com Google', async () => {
    const original = vi.fn<typeof fetch>(async () => new Response('{}'))
    const guarded = offlineFetch(original)

    await guarded('https://oauth2.googleapis.com/token', { method: 'POST' })
    await guarded(new URL('https://www.googleapis.com/oauth2/v3/certs'))

    expect(original).toHaveBeenCalledTimes(2)
  })
})

describe('isOfflineMode', () => {
  it('só liga com OFFLINE_MODE = "1"', () => {
    expect(isOfflineMode({ OFFLINE_MODE: '1' })).toBe(true)
    expect(isOfflineMode({ OFFLINE_MODE: '0' })).toBe(false)
    expect(isOfflineMode({})).toBe(false)
    expect(isOfflineMode(undefined)).toBe(false)
  })
})
