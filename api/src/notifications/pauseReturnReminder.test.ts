/// <reference types="node" />
import type { DatabaseSync } from 'node:sqlite'
import type { AnalyticsEngineDataset, D1Database } from '@cloudflare/workers-types'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { finalScore } from '../testing/matchFixtures'
import { limitD1Calls } from '../testing/d1CallLimit'
import { createSqliteD1 } from '../testing/sqliteD1'
import {
  PAUSE_GAP_DAYS,
  brtWeekMonday,
  pauseReturnWeek,
  sendPauseReturnReminders,
} from './pauseReturnReminder'
import { sendRoundReminders } from './roundReminder'

const WEDNESDAY = Date.UTC(2026, 10, 18, 10)
const BEFORE_WEEK = Date.UTC(2026, 10, 9, 10)
const AFTER_WEEK = Date.UTC(2026, 10, 23, 10)

const handles: DatabaseSync[] = []

afterEach(() => {
  for (const sqlite of handles.splice(0)) sqlite.close()
  vi.unstubAllGlobals()
})

function createFixture() {
  const { sqlite, db } = createSqliteD1()
  handles.push(sqlite)
  sqlite.exec(`
    DELETE FROM competitions;

    INSERT INTO users (id, email, provider, provider_id, user_name) VALUES
      ('ana', 'ana@example.com', 'google', 'g-ana', 'Ana'),
      ('bia', 'bia@example.com', 'google', 'g-bia', 'Bia');

    INSERT INTO competitions (id, name, slug, season, status, type, penalty_phases, visibility) VALUES
      ('bra', 'Brasileirão Série A', 'bra-2026', '2026', 'ongoing', 'league', '[]', 'public');

    INSERT INTO teams (id, name, short_name, slug, logo_url) VALUES
      ('fla', 'Flamengo', 'FLA', 'flamengo', NULL),
      ('pal', 'Palmeiras', 'PAL', 'palmeiras', NULL),
      ('cor', 'Corinthians', 'COR', 'corinthians', NULL),
      ('sao', 'São Paulo', 'SAO', 'sao-paulo', NULL);

    INSERT INTO groups (id, name, competition_id, owner_user_id, invite_code) VALUES
      ('g1', 'Realidade do BR', 'bra', 'ana', 'AAAA-1111');

    INSERT INTO group_members (id, group_id, user_id, role) VALUES
      ('gm1', 'g1', 'ana', 'owner'),
      ('gm2', 'g1', 'bia', 'member');
  `)
  return { sqlite, db: db as unknown as D1Database }
}

function addMatch(
  sqlite: DatabaseSync,
  id: string,
  start: string,
  home = 'fla',
  away = 'pal',
  postponed = 0,
) {
  sqlite
    .prepare(
      `INSERT INTO matches (id, competition_id, external_id, provider, home_team_id, away_team_id,
         start_time, status, round, postponed, locked_at, home_score, away_score)
       VALUES (?, 'bra', ?, 'football-data', ?, ?, ?, 'scheduled', '20', ?, NULL, ?, ?)`,
    )
    .run(id, id, home, away, start, postponed, ...finalScore('scheduled'))
}

function addConfirmedPauseReturn(sqlite: DatabaseSync) {
  addMatch(sqlite, 'pre-pause', '2026-10-20T22:00:00Z', 'fla', 'pal')
  addMatch(sqlite, 'return', '2026-11-18T22:00:00Z', 'cor', 'sao')
}

function sentBodies() {
  return vi.mocked(fetch).mock.calls.map(
    (call) =>
      JSON.parse(call[1]!.body as string) as {
        to: string
        subject: string
        html: string
        text: string
        headers?: Record<string, string>
      },
  )
}

function fakeAe() {
  const writeDataPoint = vi.fn()
  return { ae: { writeDataPoint } as unknown as AnalyticsEngineDataset, writeDataPoint }
}

function eventsOf(writeDataPoint: ReturnType<typeof vi.fn>, type: string) {
  return writeDataPoint.mock.calls
    .map((call) => call[0] as { blobs: string[]; doubles: number[] })
    .filter((point) => point.blobs[0] === type)
}

function run(
  db: D1Database,
  nowMs: number,
  ae?: AnalyticsEngineDataset,
  unsub?: { secret: string; apiBaseUrl: string },
) {
  return sendPauseReturnReminders(db, 'key', ae, 'https://palpitae.com.br', unsub, nowMs)
}

describe('pauseReturnWeek', () => {
  it(`usa gap de ${PAUSE_GAP_DAYS} dias e segunda-feira BRT da semana corrente`, () => {
    expect(PAUSE_GAP_DAYS).toBe(21)
    expect(brtWeekMonday(WEDNESDAY)).toBe('2026-11-16')
    const week = pauseReturnWeek(WEDNESDAY)
    expect(week.monday).toBe('2026-11-16')
    expect(week.startIso < '2026-11-18T22:00:00Z').toBe(true)
    expect(week.endIso > '2026-11-18T22:00:00Z').toBe(true)
  })
})

describe('sendPauseReturnReminders', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(null, { status: 200 })),
    )
  })

  it('não envia antes da semana de retorno com calendário confirmado', async () => {
    const { sqlite, db } = createFixture()
    addConfirmedPauseReturn(sqlite)

    await run(db, BEFORE_WEEK)

    expect(fetch).not.toHaveBeenCalled()
  })

  it('envia durante a semana de retorno para inscritos do grupo', async () => {
    const { sqlite, db } = createFixture()
    addConfirmedPauseReturn(sqlite)
    const { ae, writeDataPoint } = fakeAe()

    await run(db, WEDNESDAY, ae, {
      secret: 'unsub',
      apiBaseUrl: 'https://api.palpitae.com.br',
    })

    expect(fetch).toHaveBeenCalledTimes(2)
    const bodies = sentBodies().sort((a, b) => a.to.localeCompare(b.to))
    expect(bodies.map((b) => b.to)).toEqual(['ana@example.com', 'bia@example.com'])
    expect(bodies[0]!.subject).toBe('Brasileirão Série A volta esta semana')
    expect(bodies[0]!.html).toContain('Realidade do BR')
    expect(bodies[0]!.html).toContain('18 de novembro')
    expect(bodies[0]!.html).toContain('/grupos/g1')
    expect(bodies[0]!.headers?.['List-Unsubscribe']).toMatch(/unsubscribe\?token=/)
    expect(eventsOf(writeDataPoint, 'email_pause_return_sent')).toHaveLength(2)
    expect(eventsOf(writeDataPoint, 'cron_pause_return_reminder')[0]!.doubles).toEqual([2, 2, 0])
  })

  it('não envia depois da semana de retorno', async () => {
    const { sqlite, db } = createFixture()
    addConfirmedPauseReturn(sqlite)

    await run(db, AFTER_WEEK)

    expect(fetch).not.toHaveBeenCalled()
  })

  it('reexecução na mesma semana não duplica o envio', async () => {
    const { sqlite, db } = createFixture()
    addConfirmedPauseReturn(sqlite)

    await run(db, WEDNESDAY)
    expect(fetch).toHaveBeenCalledTimes(2)

    vi.mocked(fetch).mockClear()
    await run(db, WEDNESDAY)

    expect(fetch).not.toHaveBeenCalled()
  })

  it('usuário descadastrado não recebe o aviso', async () => {
    const { sqlite, db } = createFixture()
    addConfirmedPauseReturn(sqlite)
    sqlite.exec(`UPDATE users SET email_unsubscribed_at = datetime('now') WHERE id = 'bia'`)

    await run(db, WEDNESDAY)

    expect(fetch).toHaveBeenCalledTimes(1)
    expect(sentBodies()[0]!.to).toBe('ana@example.com')
  })

  it('sem calendário confirmado de retorno não envia', async () => {
    const { sqlite, db } = createFixture()
    addMatch(sqlite, 'a', '2026-11-11T22:00:00Z')
    addMatch(sqlite, 'b', '2026-11-18T22:00:00Z')

    await run(db, WEDNESDAY)

    expect(fetch).not.toHaveBeenCalled()
  })

  it('sem jogos posteriores à pausa não inventa data nem envia', async () => {
    const { sqlite, db } = createFixture()
    addMatch(sqlite, 'only', '2026-10-20T22:00:00Z')

    await run(db, WEDNESDAY)

    expect(fetch).not.toHaveBeenCalled()
  })

  it('quem descadastra durante o lote não recebe e libera a reserva', async () => {
    const { sqlite, db } = createFixture()
    addConfirmedPauseReturn(sqlite)

    const prepare = db.prepare.bind(db)
    let unsubChecks = 0
    const wrapped = Object.assign(Object.create(db) as D1Database, {
      prepare: (sql: string) => {
        if (sql.includes('email_unsubscribed_at AS unsub')) {
          unsubChecks++
          if (unsubChecks === 1) {
            sqlite.exec(`UPDATE users SET email_unsubscribed_at = datetime('now') WHERE id = 'ana'`)
          }
        }
        return prepare(sql)
      },
    })

    await run(wrapped, WEDNESDAY)

    expect(sentBodies().every((b) => b.to !== 'ana@example.com')).toBe(true)
    const reserved = sqlite
      .prepare(`SELECT user_id FROM email_pause_return_sends WHERE return_week = '2026-11-16'`)
      .all() as { user_id: string }[]
    expect(reserved.map((r) => r.user_id)).not.toContain('ana')
  })

  it('divide o teto de fetch com o contador compartilhado', async () => {
    const { sqlite, db } = createFixture()
    addConfirmedPauseReturn(sqlite)
    const fetchBudgetState = { used: 40, max: 45 }

    await sendPauseReturnReminders(db, 'key', undefined, undefined, undefined, WEDNESDAY, {
      fetchBudgetState,
    })

    expect(fetch).toHaveBeenCalledTimes(1)
    expect(fetchBudgetState.used).toBe(45)
  })

  it('sem saldo para um envio, não consulta o banco nem envia', async () => {
    const { sqlite, db } = createFixture()
    addConfirmedPauseReturn(sqlite)
    const limited = limitD1Calls(db)

    await sendPauseReturnReminders(limited.db, 'key', undefined, undefined, undefined, WEDNESDAY, {
      fetchBudgetState: { used: 41, max: 45 },
    })

    expect(limited.calls()).toBe(0)
    expect(fetch).not.toHaveBeenCalled()
  })

  it('com 50 no aviso e 10 no lembrete, os 10 lembretes saem e o aviso continua no dia seguinte', async () => {
    const { sqlite, db } = createFixture()
    sqlite.exec(`DELETE FROM group_members`)
    addConfirmedPauseReturn(sqlite)
    sqlite.exec(`
      INSERT INTO competitions (id, name, slug, season, status, type, penalty_phases, visibility) VALUES
        ('cdb', 'Copa do Brasil', 'cdb-2026', '2026', 'ongoing', 'cup', '[]', 'public');
      INSERT INTO groups (id, name, competition_id, owner_user_id, invite_code) VALUES
        ('g2', 'Copa', 'cdb', 'ana', 'BBBB-2222');
      INSERT INTO matches (id, competition_id, external_id, provider, home_team_id, away_team_id,
        start_time, status, round, postponed) VALUES
        ('hoje', 'cdb', 'hoje', 'football-data', 'fla', 'pal', '2026-11-17T22:00:00Z', 'scheduled', '1', 0);
    `)
    const addUsers = (prefix: string, count: number, group: string) => {
      for (let i = 0; i < count; i++) {
        const id = `${prefix}${i}`
        sqlite
          .prepare(`INSERT INTO users (id, email, provider, provider_id, user_name) VALUES (?, ?, 'google', ?, ?)`)
          .run(id, `${id}@example.com`, id, id)
        sqlite
          .prepare(`INSERT INTO group_members (id, group_id, user_id, role) VALUES (?, ?, ?, 'member')`)
          .run(`gm-${id}`, group, id)
      }
    }
    addUsers('aviso', 50, 'g1')
    addUsers('dia', 10, 'g2')
    const limited = limitD1Calls(db, 49)
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        limited.chargeFetch()
        return new Response(null, { status: 200 })
      }),
    )
    const runCron = async (nowMs: number) => {
      limited.startInvocation()
      vi.mocked(fetch).mockClear()
      const fetchBudgetState = { used: 0, max: 45 }
      const args = [limited.db, 'key', undefined, undefined, undefined, nowMs, { fetchBudgetState }] as const
      await sendRoundReminders(...args)
      await sendPauseReturnReminders(...args)
      return sentBodies().map((body) => body.to)
    }

    const first = await runCron(Date.UTC(2026, 10, 17, 10))
    const reserved = sqlite.prepare('SELECT user_id FROM email_pause_return_sends').all()
    const second = await runCron(Date.UTC(2026, 10, 19, 10))

    expect(first.filter((to) => to.startsWith('dia'))).toHaveLength(10)
    const firstNotices = first.filter((to) => to.startsWith('aviso'))
    expect(firstNotices).toHaveLength(16)
    expect(reserved).toHaveLength(16)
    expect(second).toHaveLength(21)
    expect(second.some((to) => firstNotices.includes(to))).toBe(false)
  })

  it('não aciona fallback Mailjet nem libera reserva após tentativa incerta no Resend seguida de 401', async () => {
    const { sqlite, db } = createFixture()
    addConfirmedPauseReturn(sqlite)
    sqlite.exec(`DELETE FROM group_members WHERE user_id = 'bia'`)

    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('network timeout'))
      .mockResolvedValueOnce(new Response(JSON.stringify({ message: 'unauthorized' }), { status: 401 }))
    vi.stubGlobal('fetch', fetchMock)

    await sendPauseReturnReminders(db, 'key', undefined, undefined, undefined, WEDNESDAY, {
      mailjet: { apiKey: 'mj-key', apiSecret: 'mj-secret' },
    })

    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(fetchMock.mock.calls.every(([url]) => String(url).includes('resend.com'))).toBe(true)

    const reserved = sqlite
      .prepare(`SELECT user_id FROM email_pause_return_sends WHERE return_week = '2026-11-16'`)
      .all() as { user_id: string }[]
    expect(reserved.map((r) => r.user_id)).toEqual(['ana'])
  })

  it('mantém a reserva semanal após falhas de rede e não reenvia 25 horas depois', async () => {
    const { sqlite, db } = createFixture()
    addConfirmedPauseReturn(sqlite)
    sqlite.exec(`DELETE FROM group_members WHERE user_id = 'bia'`)

    const fetchMock = vi.fn().mockRejectedValue(new TypeError('network reset'))
    vi.stubGlobal('fetch', fetchMock)

    await sendPauseReturnReminders(db, 'key', undefined, undefined, undefined, WEDNESDAY)

    expect(fetchMock).toHaveBeenCalledTimes(3)
    const reserved = sqlite
      .prepare(`SELECT user_id FROM email_pause_return_sends WHERE return_week = '2026-11-16'`)
      .all() as { user_id: string }[]
    expect(reserved.map((r) => r.user_id)).toEqual(['ana'])

    fetchMock.mockReset()
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ id: 'ok' }), { status: 200 }))

    const after25Hours = WEDNESDAY + 25 * 60 * 60 * 1000
    await sendPauseReturnReminders(db, 'key', undefined, undefined, undefined, after25Hours)
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
