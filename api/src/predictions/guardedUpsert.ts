import { lockedSql, SQL_NOW } from '../matches/locking'
import type { ExpectedPrediction } from './writeSchemas'

type PenaltyWinner = 'home' | 'away'

/**
 * Escrita de um palpite que confere a trava no próprio comando. O jogo é relido
 * com o relógio do banco (`SQL_NOW`) e, se travou depois das consultas do handler,
 * o `SELECT` não devolve linha e nada é gravado. A conferência em TypeScript vira
 * resposta rápida e quem decide é este SQL.
 *
 * Com `onlyMissing`, o palpite salvo no destino depois das consultas também fica.
 */
export function prepareGuardedUpsert(
  db: D1Database,
  { onlyMissing = false }: { onlyMissing?: boolean } = {},
): D1PreparedStatement {
  return db.prepare(
    `INSERT INTO predictions (id, user_id, group_id, match_id, predicted_home_score, predicted_away_score, predicted_penalty_winner, created_at, updated_at)
     SELECT ?, ?, ?, m.id, ?, ?, ?, ?, ?
     FROM matches m
     WHERE m.id = ? AND NOT ${lockedSql('m', SQL_NOW)}
       AND (? IS NULL OR (m.home_team_id = ? AND m.away_team_id = ?
         AND COALESCE((SELECT p.revision FROM predictions p
           WHERE p.user_id = ? AND p.group_id = ? AND p.match_id = m.id), 0) = ?))
     ON CONFLICT (user_id, group_id, match_id) DO ${
       onlyMissing
         ? 'NOTHING'
         : `UPDATE SET
       predicted_home_score     = excluded.predicted_home_score,
       predicted_away_score     = excluded.predicted_away_score,
       predicted_penalty_winner = excluded.predicted_penalty_winner,
       revision = predictions.revision + 1, needs_review = 0,
       updated_at               = excluded.updated_at`
     }`,
  )
}

/** Ordem dos parâmetros de `prepareGuardedUpsert`. */
export function guardedUpsertParams(row: {
  userId: string
  groupId: string
  matchId: string
  home: number
  away: number
  penaltyWinner: PenaltyWinner | null
  expected?: ExpectedPrediction
  now: string
}) {
  return [
    crypto.randomUUID(),
    row.userId,
    row.groupId,
    row.home,
    row.away,
    row.penaltyWinner,
    row.now,
    row.now,
    row.matchId,
    row.expected?.revision ?? null,
    row.expected?.home_team_id ?? null,
    row.expected?.away_team_id ?? null,
    row.userId,
    row.groupId,
    row.expected?.revision ?? null,
  ]
}

export type PlannedPick = {
  id: string
  expected: ExpectedPrediction
  home: number
  away: number
  penalty: PenaltyWinner | null
}

type WriteResult = 'locked' | 'saved' | 'conflict'

export async function classifyRefusals(
  db: D1Database,
  userId: string,
  groupId: string,
  picks: PlannedPick[],
) {
  if (!picks.length) return new Map<string, WriteResult>()
  const { results } = await db
    .prepare(
      `SELECT m.id, CASE
       WHEN ${lockedSql('m', SQL_NOW)} THEN 'locked'
       WHEN m.home_team_id = json_extract(j.value, '$.expected.home_team_id')
        AND m.away_team_id = json_extract(j.value, '$.expected.away_team_id')
        AND p.revision = json_extract(j.value, '$.expected.revision') + 1
        AND p.needs_review = 0
        AND p.predicted_home_score = json_extract(j.value, '$.home')
        AND p.predicted_away_score = json_extract(j.value, '$.away')
        AND p.predicted_penalty_winner IS json_extract(j.value, '$.penalty') THEN 'saved'
       ELSE 'conflict' END AS result
     FROM json_each(?) j JOIN matches m ON m.id = json_extract(j.value, '$.id')
     LEFT JOIN predictions p ON p.match_id = m.id AND p.user_id = ? AND p.group_id = ?`,
    )
    .bind(JSON.stringify(picks), userId, groupId)
    .all<{ id: string; result: WriteResult }>()
  return new Map(results.map((row) => [row.id, row.result]))
}

export async function bulkWriteResult(
  db: D1Database,
  userId: string,
  groupId: string,
  picks: PlannedPick[],
  written: D1Result[],
) {
  const results = await classifyRefusals(
    db,
    userId,
    groupId,
    picks.filter((pick, i) => pick.expected && written[i].meta.changes === 0),
  )
  const saved: string[] = []
  const conflicts: string[] = []
  const locked: string[] = []
  picks.forEach(({ id, expected }, i) => {
    if (written[i].meta.changes !== 0 || results.get(id) === 'saved') saved.push(id)
    else if (expected && results.get(id) !== 'locked') conflicts.push(id)
    else locked.push(id)
  })
  return { saved, locked, conflicts: conflicts.length ? conflicts : undefined }
}
