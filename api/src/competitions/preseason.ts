import { footballDataCompetitionConfig } from '../matches/footballDataCompetitions'

const brasileirao = footballDataCompetitionConfig('BSA')!

export const preseasonPendingSql = 'c.preseason = 1 AND c.schedule_released_at IS NULL'

export function preseasonFields(row: {
  preseason_pending: number | null
  schedule_expected_on: string | null
}) {
  return row.preseason_pending
    ? { preseason: { schedule_expected_on: row.schedule_expected_on } }
    : {}
}

export function isBrasileirao(code: string): boolean {
  return code === 'BSA' || code === String(brasileirao.id)
}

export async function registerPreseason(
  db: D1Database,
  code: string,
  season: number,
  expectedOn: string | null | undefined,
) {
  if (!isBrasileirao(code) || !Number.isInteger(season) || season < 2027 || season > 9999) {
    return {
      error: 'Escolha uma temporada do Brasileirão Série A a partir de 2027.',
      status: 400,
    } as const
  }
  if (expectedOn) {
    const date = new Date(expectedOn)
    if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== expectedOn) {
      return { error: 'Informe uma data válida para a publicação da tabela.', status: 400 } as const
    }
  }

  const slug = `${brasileirao.slugPrefix}-${season}`
  const competition = await db
    .prepare(
      `INSERT INTO competitions
         (id, name, slug, external_id, provider, season, status, type, penalty_phases,
          visibility, preseason, schedule_expected_on)
       VALUES (?, ?, ?, ?, 'football-data', ?, 'upcoming', ?, ?, 'public', 1, ?)
       ON CONFLICT (provider, external_id, season) DO UPDATE
         SET schedule_expected_on = CASE WHEN ? THEN excluded.schedule_expected_on
                                        ELSE competitions.schedule_expected_on END
         WHERE competitions.preseason = 1 AND competitions.schedule_released_at IS NULL
           AND competitions.status = 'upcoming'
       RETURNING id, name, slug, season, status, visibility, schedule_expected_on`,
    )
    .bind(
      crypto.randomUUID(),
      brasileirao.name,
      slug,
      String(brasileirao.id),
      String(season),
      brasileirao.type,
      JSON.stringify(brasileirao.penaltyPhases),
      expectedOn ?? null,
      expectedOn === undefined ? 0 : 1,
    )
    .first()
  return competition
    ? ({ competition, status: 200 } as const)
    : ({ error: 'A temporada já está cadastrada e fora da pré-temporada.', status: 409 } as const)
}
