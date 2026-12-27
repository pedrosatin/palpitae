/// <reference types="node" />
import type { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { reportD1Rows } from '../testing/d1RowsReported'
import { createSqliteD1 } from '../testing/sqliteD1'
import { dailyD1Limits } from './dailyLimits'
import { chargeDailyBudget, DAILY_BUCKET_ROWS_WRITTEN_PER_ROW } from './limits'
import { consumeWithinBudget } from './requestBuckets'
import { meterD1Rows, type D1RowUsage } from './d1Usage'

const handles: DatabaseSync[] = []
afterEach(() => {
  for (const sqlite of handles.splice(0)) sqlite.close()
  vi.restoreAllMocks()
})

function setup() {
  const { sqlite, db } = createSqliteD1()
  handles.push(sqlite)
  const reported = reportD1Rows(db, (sql) => ({
    rows_read: 3,
    rows_written: /^\s*INSERT/i.test(sql) ? 2 : 0,
  }))
  const usage: D1RowUsage = { rowsRead: 0, rowsWritten: 0 }
  return { sqlite, db, usage, metered: meterD1Rows(reported, usage) }
}

describe('meterD1Rows', () => {
  it('soma o meta de run, all e de cada instrução do batch', async () => {
    const { sqlite, metered, usage } = setup()
    const insert = metered.prepare('INSERT INTO teams (id, name, slug) VALUES (?, ?, ?)')

    await insert.bind('t1', 'Um', 'um').run()
    await metered.batch([insert.bind('t2', 'Dois', 'dois'), insert.bind('t3', 'Três', 'tres')])
    expect((await metered.prepare('SELECT id FROM teams ORDER BY id').all()).results).toHaveLength(
      3,
    )

    expect(usage).toEqual({ rowsRead: 12, rowsWritten: 6 })
    expect(sqlite.prepare('SELECT COUNT(*) AS n FROM teams').get()).toEqual({ n: 3 })
  })

  it('mede o first pelo all e devolve o mesmo que o first do D1', async () => {
    const { metered, usage } = setup()
    const select = metered.prepare('SELECT ? AS n, ? AS m')

    expect(await select.bind(7, 8).first()).toEqual({ n: 7, m: 8 })
    expect(await select.bind(7, 8).first('m')).toBe(8)
    expect(await metered.prepare('SELECT 1 AS n WHERE 0').first()).toBeNull()
    await expect(select.bind(7, 8).first('x')).rejects.toThrow('D1_COLUMN_NOTFOUND')
    await expect(select.bind(7, 8).first('toString')).rejects.toThrow('D1_COLUMN_NOTFOUND')

    expect(usage.rowsRead).toBe(15)
  })
})

describe('balde diário do D1', () => {
  const keys = { read: 'read-key', written: 'written-key' }
  const limits = { read: 100, written: 20 }
  const day = 20_000 * 86_400

  it('soma as requisições do dia e recomeça no dia seguinte', async () => {
    const { db } = setup()
    const consume = (now: number) =>
      consumeWithinBudget(db, { keys, limits }, 'minute-key', 10, now)

    await chargeDailyBudget(db, keys, { rowsRead: 60, rowsWritten: 1 }, day + 10)
    expect(await consume(day + 20)).toBe('ok')
    await chargeDailyBudget(db, keys, { rowsRead: 40, rowsWritten: 1 }, day + 30)
    expect(await consume(day + 40)).toBe('budget')

    expect(await consume(day + 86_400)).toBe('ok')
    await chargeDailyBudget(db, keys, { rowsRead: 5, rowsWritten: 0 }, day + 86_400)
    expect(await consume(day + 86_401)).toBe('ok')
  })

  it('com o orçamento esgotado não grava o balde por minuto, nem com uma só das chaves', async () => {
    for (const usage of [
      { rowsRead: 100, rowsWritten: 0 },
      { rowsRead: 0, rowsWritten: 20 },
    ]) {
      const { sqlite, db } = setup()
      await chargeDailyBudget(db, keys, usage, day)
      expect(await consumeWithinBudget(db, { keys, limits }, 'minute-key', 10, day)).toBe('budget')
      expect(hits(sqlite, 'minute-key')).toBeUndefined()
    }
  })

  it('com saldo no dia, recusa pelo limite por minuto sem passar dele', async () => {
    const { sqlite, db } = setup()
    const consume = () => consumeWithinBudget(db, { keys, limits }, 'minute-key', 2, day)
    expect([await consume(), await consume(), await consume()]).toEqual(['ok', 'ok', 'rate'])
    expect(hits(sqlite, 'minute-key')).toEqual({ hits: 2 })
  })

  const hits = (sqlite: DatabaseSync, key: string) =>
    sqlite.prepare('SELECT hits FROM request_limits WHERE bucket_key = ?').get(key)

  it('não reserva na recusa por minuto nem desconta um estorno no dia seguinte', async () => {
    const { sqlite, db } = setup()
    const reservation = { key: keys.written, amount: 1 }
    const consume = (now: number) =>
      consumeWithinBudget(db, { keys, limits, reservation }, 'minute-key', 1, now)
    expect(await consume(day)).toBe('ok')
    expect(await consume(day)).toBe('rate')
    expect(hits(sqlite, keys.written)).toEqual({ hits: 1 })
    expect(await consume(day + 86_400)).toBe('ok')
    await chargeDailyBudget(db, keys, { rowsRead: 0, rowsWritten: 0 }, day, { read: 0, written: 1 })
    expect(hits(sqlite, keys.written)).toEqual({ hits: 1 })
  })

  it('não grava nada quando a requisição não leu nem escreveu', async () => {
    const { sqlite, db } = setup()

    await chargeDailyBudget(db, keys, { rowsRead: 0, rowsWritten: 0 }, day)

    expect(sqlite.prepare('SELECT COUNT(*) AS n FROM request_limits').get()).toEqual({ n: 0 })
  })

  it('só de leitura grava só a linha de leitura, sem custo de escrita', async () => {
    const { sqlite, db } = setup()

    await chargeDailyBudget(db, keys, { rowsRead: 7, rowsWritten: 0 }, day)

    expect(hits(sqlite, keys.read)).toEqual({ hits: 7 })
    expect(hits(sqlite, keys.written)).toBeUndefined()
  })

  it('cobra das linhas escritas o custo de cada linha do balde gravada', async () => {
    const { sqlite, db } = setup()

    await chargeDailyBudget(db, keys, { rowsRead: 0, rowsWritten: 1 }, day)
    expect(hits(sqlite, keys.read)).toBeUndefined()
    expect(hits(sqlite, keys.written)).toEqual({ hits: 1 + DAILY_BUCKET_ROWS_WRITTEN_PER_ROW })

    await chargeDailyBudget(db, keys, { rowsRead: 3, rowsWritten: 1 }, day + 1)
    expect(hits(sqlite, keys.read)).toEqual({ hits: 3 })
    expect(hits(sqlite, keys.written)).toEqual({
      hits: 2 + 3 * DAILY_BUCKET_ROWS_WRITTEN_PER_ROW,
    })
  })
})

describe('dailyD1Limits', () => {
  it('aceita inteiro positivo e volta ao padrão com valor fora do inteiro seguro', () => {
    expect(dailyD1Limits({ D1_DAILY_ROWS_READ_PER_USER: ' 1000 ' })).toEqual({
      read: 1000,
      written: 5_000,
    })

    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    for (const value of ['0', '1e9', '9007199254740993', '9'.repeat(400)]) {
      expect(dailyD1Limits({ D1_DAILY_ROWS_WRITTEN_PER_USER: value }).written).toBe(5_000)
    }
    expect(error).toHaveBeenCalledTimes(4)
  })
})
