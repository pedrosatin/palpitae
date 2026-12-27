import type { Context } from 'hono'
import { planClassifiedRuleChange } from '../matches/scoring'
import { enforceDailyWriteBudget } from '../security/limits'
import type { AppContext } from '../types'

type GroupPatchFields = {
  name?: string
  pointsClassified?: number
  joinRequestsEnabled?: boolean
  doubleMatchEnabled?: boolean
}

type SimpleUpdates = {
  clauses: string[]
  values: (string | number)[]
}

function collectSimpleUpdates(fields: GroupPatchFields): SimpleUpdates {
  const clauses: string[] = []
  const values: (string | number)[] = []
  if (fields.name !== undefined) {
    clauses.push('name = ?')
    values.push(fields.name)
  }
  if (fields.joinRequestsEnabled !== undefined) {
    clauses.push('join_requests_enabled = ?')
    values.push(fields.joinRequestsEnabled ? 1 : 0)
  }
  if (fields.doubleMatchEnabled !== undefined) {
    clauses.push('double_match_enabled = ?')
    values.push(fields.doubleMatchEnabled ? 1 : 0)
  }
  return { clauses, values }
}

async function needsClassifiedRescore(
  db: D1Database,
  groupId: string,
  currentPoints: number,
  nextPoints: number,
  simpleUpdates: SimpleUpdates,
): Promise<boolean> {
  if (nextPoints !== currentPoints) return true
  if (simpleUpdates.clauses.length > 0) {
    const result = await db
      .prepare(
        `UPDATE groups SET ${simpleUpdates.clauses.join(', ')} WHERE id = ? AND points_classified = ?`,
      )
      .bind(...simpleUpdates.values, groupId, nextPoints)
      .run()
    return result.meta.changes === 0
  }
  const current = await db
    .prepare('SELECT points_classified FROM groups WHERE id = ?')
    .bind(groupId)
    .first<{ points_classified: number }>()
  return current?.points_classified !== nextPoints
}

function isSnapshotChangedError(error: unknown): boolean {
  const detail = String(error) + String(error instanceof Error ? error.cause : '')
  return detail.includes('classified_snapshot_changed')
}

async function applyClassifiedRescore(
  c: Context<AppContext>,
  db: D1Database,
  group: { id: string; competition_id: string },
  pointsClassified: number,
  simpleUpdates: SimpleUpdates,
): Promise<Response | null> {
  const clauses = [...simpleUpdates.clauses, 'points_classified = ?']
  const values = [...simpleUpdates.values, pointsClassified]
  const updateGroup = db
    .prepare(`UPDATE groups SET ${clauses.join(', ')} WHERE id = ?`)
    .bind(...values, group.id)

  for (let attempt = 0; attempt < 3; attempt++) {
    const { statements, updatedPredictions, leaderboardRows } = await planClassifiedRuleChange(
      db,
      group.id,
      group.competition_id,
      pointsClassified,
    )
    const [snapshotGuard, ...scoringUpdates] = statements
    const budgetError = await enforceDailyWriteBudget(
      c,
      updatedPredictions + leaderboardRows + 1,
    )
    if (budgetError) return budgetError
    try {
      const batch = snapshotGuard
        ? [snapshotGuard, updateGroup, ...scoringUpdates]
        : [updateGroup, ...scoringUpdates]
      await db.batch(batch)
      return null
    } catch (error) {
      if (!isSnapshotChangedError(error)) throw error
      if (attempt === 2) {
        return c.json({ error: 'Os resultados mudaram durante a edição. Tente novamente.' }, 409)
      }
    }
  }
  return null
}

export async function applyGroupPatch(
  c: Context<AppContext>,
  db: D1Database,
  group: { id: string; competition_id: string; points_classified: number },
  fields: GroupPatchFields,
): Promise<{ classifiedChanged: boolean; error?: Response }> {
  const simpleUpdates = collectSimpleUpdates(fields)
  if (fields.pointsClassified === undefined) {
    if (simpleUpdates.clauses.length > 0) {
      await db
        .prepare(`UPDATE groups SET ${simpleUpdates.clauses.join(', ')} WHERE id = ?`)
        .bind(...simpleUpdates.values, group.id)
        .run()
    }
    return { classifiedChanged: false }
  }

  const classifiedChanged = await needsClassifiedRescore(
    db,
    group.id,
    group.points_classified,
    fields.pointsClassified,
    simpleUpdates,
  )
  if (!classifiedChanged) return { classifiedChanged: false }

  const error = await applyClassifiedRescore(
    c,
    db,
    group,
    fields.pointsClassified,
    simpleUpdates,
  )
  if (error) return { classifiedChanged: false, error }
  return { classifiedChanged: true }
}
