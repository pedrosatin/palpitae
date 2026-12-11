// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest'
import { onRequest as proxy } from '../../functions/api/[[path]]'
import { planInviteRewrite, prepareInviteOpenReport } from '../../functions/convite/[code]'
import { onRequest as groupPage } from '../../functions/grupo/[publicId]'
import { buildInviteFunnelSetCookie } from '../../functions/_inviteFunnelCorr'
import { apiBaseUrl, cookieName, siteUrl } from '../../functions/_deployEnv'

const HOMOLOG = {
  API_URL: 'https://api.homolog.palpitae.com.br',
  SITE_URL: 'https://homolog.palpitae.com.br',
  COOKIE_PREFIX: 'homolog_',
  COOKIE_DOMAIN: '.homolog.palpitae.com.br',
}
const BROWSER_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1'

describe('variáveis do projeto Pages', () => {
  it('sem variável, valem os hosts e nomes de cookie da produção', () => {
    expect(apiBaseUrl({})).toBe('https://api.palpitae.com.br')
    expect(siteUrl(undefined)).toBe('https://palpitae.com.br')
    expect(cookieName({}, 'session')).toBe('session')
  })

  it('com as da homologação, trocam hosts e nomes', () => {
    expect(apiBaseUrl({ API_URL: 'https://api.homolog.palpitae.com.br/' })).toBe(
      'https://api.homolog.palpitae.com.br',
    )
    expect(siteUrl(HOMOLOG)).toBe('https://homolog.palpitae.com.br')
    expect(cookieName(HOMOLOG, 'session')).toBe('homolog_session')
  })

  it('o cookie do funil fica no domínio da homologação mesmo sem COOKIE_DOMAIN', () => {
    const { COOKIE_DOMAIN: _omitido, ...semDominio } = HOMOLOG
    const homolog = buildInviteFunnelSetCookie(
      'v',
      'https://homolog.palpitae.com.br/convite/HMLG-2727',
      undefined,
      semDominio,
    )
    expect(homolog).toContain('Domain=.homolog.palpitae.com.br')
    expect(homolog).not.toContain('Domain=.palpitae.com.br')

    const producao = buildInviteFunnelSetCookie('v', 'https://palpitae.com.br/convite/ABCD-1234')
    expect(producao).toContain('Domain=.palpitae.com.br')
  })
})

describe('Functions na homologação', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('o proxy manda /api/* para a API da homologação, com o host dela', async () => {
    const fetchMock = vi.fn(async () => new Response('ok'))
    vi.stubGlobal('fetch', fetchMock)

    await proxy({
      request: new Request('https://homolog.palpitae.com.br/api/health?x=1'),
      env: HOMOLOG,
    })

    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('https://api.homolog.palpitae.com.br/health?x=1')
    expect(new Headers(init.headers).get('host')).toBe('api.homolog.palpitae.com.br')
  })

  it('o cookie do funil leva o prefixo e o domínio da homologação', () => {
    const header = buildInviteFunnelSetCookie(
      'v1.x.1',
      'https://homolog.palpitae.com.br/convite/ABCD-EF23',
      undefined,
      HOMOLOG,
    )
    expect(header).toMatch(/^homolog_invite_funnel=v1\.x\.1;/)
    expect(header).toContain('Domain=.homolog.palpitae.com.br')
    expect(
      buildInviteFunnelSetCookie('v1.x.1', 'https://palpitae.com.br/convite/ABCD-EF23'),
    ).toMatch(/^invite_funnel=v1\.x\.1;.*Domain=\.palpitae\.com\.br$/)
  })

  it('a sessão da produção não conta como sessão na homologação', async () => {
    const request = (cookie: string) =>
      new Request('https://homolog.palpitae.com.br/convite/ABCD-EF23', {
        headers: { 'User-Agent': BROWSER_UA, Cookie: cookie },
      })

    const production = await prepareInviteOpenReport(
      request('session=jwt'),
      'ABCD-EF23',
      false,
      Date.now(),
      HOMOLOG,
    )
    const homolog = await prepareInviteOpenReport(
      request('homolog_session=jwt'),
      'ABCD-EF23',
      false,
      Date.now(),
      HOMOLOG,
    )

    expect(production!.alreadyAuthed).toBe(false)
    expect(homolog!.alreadyAuthed).toBe(true)
  })

  it('o convite aponta o og:url para o site da homologação', () => {
    expect(planInviteRewrite('ABCD-EF23', null, false, siteUrl(HOMOLOG)).pageUrl).toBe(
      'https://homolog.palpitae.com.br/convite/ABCD-EF23',
    )
  })

  it('a página do grupo busca a prévia na API da homologação', async () => {
    const fetchMock = vi.fn(async () => Response.json({}, { status: 404 }))
    vi.stubGlobal('fetch', fetchMock)
    vi.stubGlobal(
      'HTMLRewriter',
      class {
        on() {
          return this
        }
        transform(response: Response) {
          return response
        }
      },
    )
    const publicId = 'a'.repeat(32)

    await groupPage({
      request: new Request(`https://homolog.palpitae.com.br/grupo/${publicId}`),
      env: { ...HOMOLOG, ASSETS: { fetch: async () => new Response('<html></html>') } },
      params: { publicId },
    })

    expect(fetchMock.mock.calls[0]![0]).toBe(
      `https://api.homolog.palpitae.com.br/public/groups/${publicId}`,
    )
  })
})
