import { afterEach, expect, it, vi } from 'vitest'
import { createSqliteD1 } from '../testing/sqliteD1'
import { sendScheduleReleaseEmails } from './scheduleRelease'

afterEach(() => vi.unstubAllGlobals())

function setup() {
  const { db, sqlite } = createSqliteD1()
  sqlite.exec(`
    INSERT INTO competitions (id,name,slug,status,visibility,season,preseason,schedule_released_at)
    VALUES ('cup','Copa','cup','upcoming','public','2027',1,datetime('now'));
    INSERT INTO users (id,email,provider,provider_id) VALUES ('a','a@example.test','google','a');
    INSERT INTO groups (id,name,competition_id,owner_user_id,invite_code)
    VALUES ('g','Grupo','cup','a','TEST0001');
    INSERT INTO group_members (id,group_id,user_id) VALUES ('m','g','a');
  `)
  const env = {
    DB: db,
    JWT_SECRET: 'local',
    BASE_URL: 'https://api.example.test',
    FRONTEND_URL: 'https://example.test',
    RESEND_API_KEY: 'stub',
    MAILJET_API_KEY: 'stub',
    MAILJET_API_SECRET: 'stub',
    REMINDER_FETCH_BUDGET: '4',
  }
  const hosts: string[] = []
  const send = vi.fn(async (url: string) => {
    const host = new URL(url).hostname
    hosts.push(host)
    if (host === 'api.resend.com')
      return Response.json({ name: 'daily_quota_exceeded' }, { status: 429 })
    return Response.json({})
  })
  vi.stubGlobal('fetch', send)
  return { env, sqlite, hosts, send }
}

it('reserva o envio alternativo uma única vez mesmo com dois cron simultâneos', async () => {
  const { env, sqlite, hosts } = setup()
  try {
    const now = Date.now()
    await Promise.all([sendScheduleReleaseEmails(env, now), sendScheduleReleaseEmails(env, now)])
    await sendScheduleReleaseEmails(env, now + 3600000)
    expect(hosts).toEqual(['api.resend.com', 'api.mailjet.com'])
    expect(
      sqlite
        .prepare('SELECT schedule_notice_completed_at AS done FROM competitions WHERE id = ?')
        .get('cup')?.done,
    ).toBeTruthy()
    expect(
      sqlite.prepare('SELECT sent_at FROM email_schedule_release_sends').get()?.sent_at,
    ).toBeTruthy()
  } finally {
    sqlite.close()
  }
})

it('respeita o limite de uma chamada e deixa a recusa definitiva para depois', async () => {
  const { env, sqlite, hosts } = setup()
  try {
    await sendScheduleReleaseEmails({ ...env, REMINDER_FETCH_BUDGET: '1' })
    expect(hosts).toEqual(['api.resend.com'])
    expect(sqlite.prepare('SELECT count(*) n FROM email_schedule_release_sends').get()?.n).toBe(0)
    await sendScheduleReleaseEmails(env)
    expect(hosts.at(-1)).toBe('api.mailjet.com')
  } finally {
    sqlite.close()
  }
})

it('não repete um envio incerto da Mailjet na execução seguinte', async () => {
  const { env, sqlite, send } = setup()
  try {
    send
      .mockResolvedValueOnce(new Response('', { status: 403 }))
      .mockRejectedValueOnce(new Error('timeout'))
    const now = Date.now()
    await sendScheduleReleaseEmails(env, now)
    const writeDataPoint = vi.fn()
    await sendScheduleReleaseEmails({ ...env, AE: { writeDataPoint } }, now + 3600000)
    expect(writeDataPoint).toHaveBeenCalledWith(
      expect.objectContaining({
        blobs: expect.arrayContaining(['schedule_release_abandoned_alert']),
        doubles: [1],
      }),
    )
    expect(send).toHaveBeenCalledTimes(2)
    expect(
      sqlite
        .prepare('SELECT schedule_notice_completed_at AS done FROM competitions WHERE id = ?')
        .get('cup')?.done,
    ).toBeNull()
    expect(
      sqlite.prepare('SELECT sent_at FROM email_schedule_release_sends').get()?.sent_at,
    ).toBeNull()
  } finally {
    sqlite.close()
  }
})

it('uma falha de rede seguida de recusa não autoriza outro provedor', async () => {
  const { env, sqlite, send, hosts } = setup()
  try {
    send.mockRejectedValueOnce(new Error('timeout'))
    const now = Date.now()
    await sendScheduleReleaseEmails(env, now)
    await sendScheduleReleaseEmails(env, now + 3600000)
    expect(hosts).toEqual(['api.resend.com'])
    expect(
      sqlite.prepare('SELECT sent_at FROM email_schedule_release_sends').get()?.sent_at,
    ).toBeNull()
  } finally {
    sqlite.close()
  }
})

it('para na primeira recusa de cota dos dois provedores e preserva o restante da fila', async () => {
  const { env, sqlite, send } = setup()
  try {
    sqlite.exec(`
      INSERT INTO users (id,email,provider,provider_id) VALUES ('b','b@example.test','google','b');
      INSERT INTO group_members (id,group_id,user_id) VALUES ('m2','g','b');
    `)
    send.mockResolvedValueOnce(new Response('', { status: 403 }))
    send.mockResolvedValueOnce(new Response('', { status: 429 }))
    await sendScheduleReleaseEmails(env)
    expect(send).toHaveBeenCalledTimes(2)
    expect(
      sqlite.prepare("SELECT count(*) n FROM email_schedule_release_sends WHERE user_id='b'").get()
        ?.n,
    ).toBe(0)
  } finally {
    sqlite.close()
  }
})
