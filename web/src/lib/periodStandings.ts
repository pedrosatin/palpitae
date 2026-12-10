import { isListOf, isRecord } from './responseShape'

export interface PeriodStandingRow {
  user_id: string
  points: number
  exact_hits: number
}

export interface TurnoCut {
  cut_round: number
  last_round: number
}

export interface PeriodStandings {
  turno: TurnoCut | null
  months: string[]
  standings: Record<string, PeriodStandingRow[]>
}

export type PeriodKind = 'temporada' | 'turno' | 'mes'

const MONTH_KEY_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/

function parseTurnoCut(value: unknown): TurnoCut | null {
  if (!isRecord(value)) return null
  const cutRound = value.cut_round
  const lastRound = value.last_round
  const cutOk =
    typeof cutRound === 'number' &&
    typeof lastRound === 'number' &&
    Number.isInteger(cutRound) &&
    Number.isInteger(lastRound) &&
    cutRound >= 1 &&
    lastRound >= cutRound
  return cutOk ? { cut_round: cutRound, last_round: lastRound } : null
}

/**
 * Lê `{ turno, months, standings }` de `GET /groups/:id/period-standings`.
 * Corpo fora do formato devolve null.
 */
export function parsePeriodStandings(body: unknown): PeriodStandings | null {
  if (!isRecord(body)) return null
  const turno = body.turno === null ? null : parseTurnoCut(body.turno)
  if (body.turno !== null && turno === null) return null

  const monthsRaw = body.months
  if (!Array.isArray(monthsRaw) || monthsRaw.some((month) => typeof month !== 'string')) {
    return null
  }
  const months = monthsRaw as string[]
  if (months.some((month) => !MONTH_KEY_PATTERN.test(month))) return null

  if (!isRecord(body.standings)) return null
  const standings: Record<string, PeriodStandingRow[]> = {}
  for (const [period, rows] of Object.entries(body.standings)) {
    const knownPeriod = period === 'turno-1' || period === 'turno-2' || MONTH_KEY_PATTERN.test(period)
    const ok =
      knownPeriod && isListOf(rows, { user_id: 'string', points: 'number', exact_hits: 'number' })
    if (!ok) return null
    standings[period] = rows as unknown as PeriodStandingRow[]
  }

  if (months.some((month) => !(month in standings))) return null
  if (turno !== null && (!('turno-1' in standings) || !('turno-2' in standings))) return null

  return { turno, months, standings }
}

const MONTH_LABEL_FORMAT = new Intl.DateTimeFormat('pt-BR', {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
})

/** Rótulo de um mês do recorte, como `Novembro de 2026`. */
export function formatMonthLabel(monthKey: string): string {
  const parsed = new Date(`${monthKey}-01T00:00:00Z`)
  if (Number.isNaN(parsed.getTime())) return monthKey
  const label = MONTH_LABEL_FORMAT.format(parsed)
  return label.charAt(0).toUpperCase() + label.slice(1)
}

/** Rótulo de um turno, como `1º turno`. */
export function formatTurnoLabel(turnoId: 'turno-1' | 'turno-2'): string {
  return turnoId === 'turno-1' ? '1º turno' : '2º turno'
}

/**
 * Linha do recorte visível na UI: as rodadas de cada turno, com o corte que a
 * API calculou do calendário. Mês e temporada não têm linha extra: o seletor
 * já carrega o rótulo.
 */
export function periodScopeText(view: string, turno: TurnoCut | null): string | null {
  if (view === 'turno-1' && turno) return `Pontos das rodadas 1 a ${turno.cut_round}.`
  if (view === 'turno-2' && turno) {
    const first = turno.cut_round + 1
    return `Pontos das rodadas ${first} a ${turno.last_round}.`
  }
  return null
}

/**
 * Turno padrão ao abrir o recorte: o 2º quando já tem ponto nele, senão o 1º.
 */
export function defaultTurnoId(
  standings: Record<string, PeriodStandingRow[]>,
): 'turno-1' | 'turno-2' {
  const second = standings['turno-2'] ?? []
  return second.some((row) => row.points > 0) ? 'turno-2' : 'turno-1'
}
