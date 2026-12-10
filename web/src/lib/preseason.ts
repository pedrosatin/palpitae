import { isRecord } from './responseShape'

export type Preseason = { schedule_expected_on: string | null }

export function parsePreseason(value: unknown): Preseason | undefined {
  if (!isRecord(value)) return undefined
  const date = value.schedule_expected_on
  return { schedule_expected_on: typeof date === 'string' ? date : null }
}

const scheduleDateFormat = new Intl.DateTimeFormat('pt-BR', {
  day: 'numeric',
  month: 'long',
  timeZone: 'UTC',
})

export function preseasonScheduleText(preseason: Preseason): string {
  const date = new Date(preseason.schedule_expected_on ?? '')
  return Number.isFinite(date.getTime())
    ? `A previsão é que a tabela saia em ${scheduleDateFormat.format(date)}.`
    : 'A tabela ainda não saiu.'
}
