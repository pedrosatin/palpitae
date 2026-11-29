import { describe, expect, it } from 'vitest'
import {
  INVITE_FUNNEL_TTL_SECONDS,
  classifyInviteOAuthCorrelation,
  formatInviteFunnelCookie,
  hashInviteCorrToken,
  mintInviteFunnelToken,
  parseInviteAuthFlag,
  parseInviteCorrHash,
  readInviteCorrFromCookie,
  resolveInviteFunnelCookie,
  summarizeInviteOAuthFunnel,
} from './inviteOAuthFunnel'

describe('parseInviteCorrHash', () => {
  it('aceita só 16 hex minúsculos', () => {
    expect(parseInviteCorrHash('0123456789abcdef')).toBe('0123456789abcdef')
    expect(parseInviteCorrHash('0123456789ABCDEF')).toBe('')
    expect(parseInviteCorrHash('curto')).toBe('')
    expect(parseInviteCorrHash('ABCD-EF23')).toBe('')
    expect(parseInviteCorrHash(undefined)).toBe('')
  })
})

describe('parseInviteAuthFlag', () => {
  it('reconhece ja_autenticado e a marca 1 da Function', () => {
    expect(parseInviteAuthFlag('ja_autenticado')).toBe('ja_autenticado')
    expect(parseInviteAuthFlag('1')).toBe('ja_autenticado')
    expect(parseInviteAuthFlag('')).toBe('')
    expect(parseInviteAuthFlag('google')).toBe('')
  })
})

describe('cookie de correlação (24 h)', () => {
  it('emite token sem código, e-mail ou nome e devolve hash estável', async () => {
    const token = mintInviteFunnelToken()
    expect(token).toMatch(/^[0-9a-f]{32}$/)
    expect(token).not.toContain('@')
    expect(token).not.toMatch(/[A-Z]/)
    const hash = await hashInviteCorrToken(token)
    expect(hash).toMatch(/^[0-9a-f]{16}$/)
    expect(await hashInviteCorrToken(token)).toBe(hash)
  })

  it('reusa o cookie vigente e emite outro depois de 24 h', async () => {
    const now = Date.parse('2026-11-29T12:00:00Z')
    const first = await resolveInviteFunnelCookie(undefined, now)
    expect(first.reused).toBe(false)

    const again = await resolveInviteFunnelCookie(first.value, now + 60_000)
    expect(again.reused).toBe(true)
    expect(again.corrHash).toBe(first.corrHash)
    expect(again.value).toBe(first.value)

    const expiredAt = now + (INVITE_FUNNEL_TTL_SECONDS + 1) * 1000
    const after = await resolveInviteFunnelCookie(first.value, expiredAt)
    expect(after.reused).toBe(false)
    expect(after.corrHash).not.toBe(first.corrHash)
  })

  it('readInviteCorrFromCookie recusa valor adulterado ou futuro demais', async () => {
    const now = Date.parse('2026-11-29T12:00:00Z')
    const token = 'a'.repeat(32)
    const value = formatInviteFunnelCookie(token, Math.floor(now / 1000))
    expect(await readInviteCorrFromCookie(value, now)).toBe(await hashInviteCorrToken(token))
    expect(await readInviteCorrFromCookie('v1.naohex.1', now)).toBe('')
    expect(await readInviteCorrFromCookie(formatInviteFunnelCookie(token, Math.floor(now / 1000) + 10), now)).toBe(
      '',
    )
  })
})

describe('classifyInviteOAuthCorrelation', () => {
  it('prioriza sucesso, depois login preexistente, falha técnica e unknown', () => {
    expect(
      classifyInviteOAuthCorrelation({
        alreadyAuthed: true,
        hasLoginSuccess: true,
        hasTechnicalFailure: true,
      }),
    ).toBe('login_success')
    expect(
      classifyInviteOAuthCorrelation({
        alreadyAuthed: true,
        hasLoginSuccess: false,
        hasTechnicalFailure: true,
      }),
    ).toBe('ja_autenticado')
    expect(
      classifyInviteOAuthCorrelation({
        alreadyAuthed: false,
        hasLoginSuccess: true,
        hasTechnicalFailure: true,
      }),
    ).toBe('login_success')
    expect(
      classifyInviteOAuthCorrelation({
        alreadyAuthed: false,
        hasLoginSuccess: false,
        hasTechnicalFailure: true,
      }),
    ).toBe('oauth_technical_failure')
    expect(
      classifyInviteOAuthCorrelation({
        alreadyAuthed: false,
        hasLoginSuccess: false,
        hasTechnicalFailure: false,
      }),
    ).toBe('unknown')
  })
})

describe('summarizeInviteOAuthFunnel', () => {
  const A = 'aaaaaaaaaaaaaaaa'
  const B = 'bbbbbbbbbbbbbbbb'
  const C = 'cccccccccccccccc'

  it('conta aberturas repetidas na mesma correlação sem inflar logins', () => {
    const totals = summarizeInviteOAuthFunnel(
      [
        { corr: A, auth_flag: '', events: 3 },
        { corr: B, auth_flag: '', events: 1 },
      ],
      [{ event_type: 'login_success', corr: A, events: 1 }],
    )
    expect(totals.opens).toBe(4)
    expect(totals.opensWithCorrelation).toBe(4)
    expect(totals.uniqueCorrelations).toBe(2)
    expect(totals.correlatedLogins).toBe(1)
    expect(totals.unknownExits).toBe(1)
    expect(totals.technicalFailures).toBe(0)
    expect(totals.attributionWindowHours).toBe(24)
  })

  it('separa falha técnica de unknown e ignora login global sem correlação', () => {
    const totals = summarizeInviteOAuthFunnel(
      [
        { corr: A, auth_flag: '', events: 1 },
        { corr: B, auth_flag: '', events: 1 },
        { corr: '', auth_flag: '', events: 5 },
      ],
      [
        { event_type: 'oauth_error', corr: A, events: 1 },
        { event_type: 'login_success', corr: '', events: 99 },
      ],
    )
    expect(totals.opens).toBe(7)
    expect(totals.opensWithCorrelation).toBe(2)
    expect(totals.technicalFailures).toBe(1)
    expect(totals.unknownExits).toBe(1)
    expect(totals.correlatedLogins).toBe(0)
  })

  it('marca login preexistente e não o trata como unknown', () => {
    const totals = summarizeInviteOAuthFunnel(
      [{ corr: C, auth_flag: 'ja_autenticado', events: 2 }],
      [],
    )
    expect(totals.alreadyAuthedOpens).toBe(2)
    expect(totals.alreadyAuthedCorrelations).toBe(1)
    expect(totals.uniqueCorrelations).toBe(1)
    expect(totals.unknownExits).toBe(0)
    expect(totals.correlatedLogins).toBe(0)
  })

  it('reabrir o convite já logado depois de concluir o OAuth mantém o login contado', () => {
    const totals = summarizeInviteOAuthFunnel(
      [
        { corr: A, auth_flag: '', events: 1 },
        { corr: A, auth_flag: 'ja_autenticado', events: 1 },
      ],
      [{ event_type: 'login_success', corr: A, events: 1 }],
    )
    expect(totals.uniqueCorrelations).toBe(1)
    expect(totals.correlatedLogins).toBe(1)
    expect(totals.alreadyAuthedCorrelations).toBe(0)
    expect(totals.unknownExits).toBe(0)
  })

  it('sucesso prevalece sobre falha técnica na mesma correlação', () => {
    const totals = summarizeInviteOAuthFunnel(
      [{ corr: A, auth_flag: '', events: 1 }],
      [
        { event_type: 'login_failure', corr: A, events: 1 },
        { event_type: 'login_success', corr: A, events: 1 },
      ],
    )
    expect(totals.correlatedLogins).toBe(1)
    expect(totals.technicalFailures).toBe(0)
  })
})
