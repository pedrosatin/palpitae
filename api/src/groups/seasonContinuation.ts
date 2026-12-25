import { notBannedSql } from './ranking'
import {
  ACTIVE_GROUPS_OWNED_COUNT_SQL,
  ACTIVE_MEMBERSHIPS_COUNT_SQL,
  MAX_ACTIVE_GROUPS_OWNED,
  MAX_ACTIVE_MEMBERSHIPS,
  OWNED_CAP_ERROR,
  CREATE_MEMBERSHIP_CAP_ERROR,
} from './groupCaps'
import { generatePublicId } from './joinRequests'

const SEASON_CONTINUE_OWNER_ONLY = 'Só o dono do grupo pode continuar na próxima temporada'
const SEASON_CONTINUE_NO_NEXT =
  'A próxima temporada desta competição ainda não está disponível'
export const SEASON_CONTINUE_INVITE_NOT_FOUND = 'Convite não encontrado'
export const SEASON_CONTINUE_INVITE_GONE = 'Este convite não está mais pendente'
export type NextSeasonCompetition = {
  id: string
  name: string
  season: string
  visibility: string | null
}

export type SeasonInviteRow = {
  id: string
  target_group_id: string
  group_name: string
  competition_id: string
  competition_name: string
  season: string
  source_group_name: string
}

function generateInviteCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  const array = new Uint8Array(8)
  crypto.getRandomValues(array)
  const raw = Array.from(array)
    .map((b) => chars[b % chars.length])
    .join('')
  return `${raw.slice(0, 4)}-${raw.slice(4)}`
}

async function pickUniqueInviteCode(db: D1Database): Promise<string | null> {
  const candidates = Array.from({ length: 5 }, () => generateInviteCode())
  const placeholders = candidates.map(() => '?').join(',')
  const existing = await db
    .prepare(`SELECT invite_code FROM groups WHERE invite_code IN (${placeholders})`)
    .bind(...candidates)
    .all<{ invite_code: string }>()
  const existingSet = new Set(existing.results.map((r) => r.invite_code))
  return candidates.find((c) => !existingSet.has(c)) ?? null
}

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Error && /UNIQUE constraint failed/i.test(error.message)
}

export async function findNextSeasonCompetition(
  db: D1Database,
  competitionId: string,
): Promise<NextSeasonCompetition | null> {
  return db
    .prepare(
      `SELECT next.id, next.name, next.season, next.visibility
       FROM competitions current
       JOIN competitions next
         ON next.provider IS NOT NULL
        AND current.provider IS NOT NULL
        AND next.provider = current.provider
        AND next.external_id IS NOT NULL
        AND current.external_id IS NOT NULL
        AND next.external_id = current.external_id
        AND CAST(next.season AS INTEGER) = CAST(current.season AS INTEGER) + 1
       WHERE current.id = ?
       LIMIT 1`,
    )
    .bind(competitionId)
    .first<NextSeasonCompetition>()
}

export async function findSuccessorGroupId(
  db: D1Database,
  sourceGroupId: string,
): Promise<string | null> {
  const row = await db
    .prepare(
      `SELECT id FROM groups
       WHERE predecessor_group_id = ? AND deleted_at IS NULL
       LIMIT 1`,
    )
    .bind(sourceGroupId)
    .first<{ id: string }>()
  return row?.id ?? null
}

export async function listPendingSeasonInvites(
  db: D1Database,
  userId: string,
): Promise<SeasonInviteRow[]> {
  const { results } = await db
    .prepare(
      `SELECT
         i.id,
         i.target_group_id,
         tg.name AS group_name,
         c.id AS competition_id,
         c.name AS competition_name,
         c.season,
         sg.name AS source_group_name
       FROM group_season_invites i
       JOIN groups tg ON tg.id = i.target_group_id AND tg.deleted_at IS NULL
       JOIN groups sg ON sg.id = i.source_group_id
       JOIN competitions c ON c.id = tg.competition_id
       WHERE i.user_id = ? AND i.status = 'pending'
         AND NOT EXISTS (
           SELECT 1 FROM group_members gm
           WHERE gm.group_id = i.target_group_id AND gm.user_id = i.user_id
         )
       ORDER BY i.created_at DESC, i.id DESC`,
    )
    .bind(userId)
    .all<SeasonInviteRow>()
  return results
}

type SourceGroup = {
  id: string
  name: string
  competition_id: string
  owner_user_id: string
  points_exact: number
  points_winner: number
  points_penalty: number
  points_classified: number
  predictions_visibility: string
  double_match_enabled: number
  max_members: number
  join_requests_enabled: number
}

export type ContinueSeasonResult =
  | {
      ok: true
      group: {
        id: string
        name: string
        competition_id: string
        invite_code: string
        public_id: string
      }
      created: boolean
      inviteUserIds: string[]
      next: NextSeasonCompetition
    }
  | { ok: false; error: string; status: 403 | 404 | 409 | 503 }

async function createSuccessorGroup(
  db: D1Database,
  source: SourceGroup,
  next: NextSeasonCompetition,
  ownerUserId: string,
): Promise<{ id: string; invite_code: string; public_id: string } | null> {
  const groupId = crypto.randomUUID()
  const memberId = crypto.randomUUID()
  const public_id = generatePublicId()

  for (let attempt = 0; attempt < 3; attempt++) {
    const inviteCode = await pickUniqueInviteCode(db)
    if (!inviteCode) continue
    try {
      const [group] = await db.batch([
        db
          .prepare(
            `INSERT INTO groups (
               id, name, competition_id, owner_user_id, invite_code, public_id,
               points_exact, points_winner, points_penalty, points_classified,
               predictions_visibility, double_match_enabled, max_members, join_requests_enabled,
               predecessor_group_id
             )
             SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
              WHERE ${ACTIVE_GROUPS_OWNED_COUNT_SQL} < ?
                AND ${ACTIVE_MEMBERSHIPS_COUNT_SQL} < ?
                AND NOT EXISTS (
                  SELECT 1 FROM groups
                  WHERE predecessor_group_id = ? AND deleted_at IS NULL
                )`,
          )
          .bind(
            groupId,
            source.name,
            next.id,
            ownerUserId,
            inviteCode,
            public_id,
            source.points_exact,
            source.points_winner,
            source.points_penalty,
            source.points_classified,
            source.predictions_visibility,
            source.double_match_enabled ? 1 : 0,
            source.max_members,
            source.join_requests_enabled,
            source.id,
            ownerUserId,
            MAX_ACTIVE_GROUPS_OWNED,
            ownerUserId,
            MAX_ACTIVE_MEMBERSHIPS,
            source.id,
          ),
        db
          .prepare(
            `INSERT INTO group_members (id, group_id, user_id, role)
             SELECT ?, ?, ?, 'owner'
              WHERE EXISTS (SELECT 1 FROM groups WHERE id = ?)`,
          )
          .bind(memberId, groupId, ownerUserId, groupId),
      ])
      if (group.meta.changes > 0) {
        return { id: groupId, invite_code: inviteCode, public_id }
      }
      return null
    } catch (error) {
      if (isUniqueViolation(error)) continue
      throw error
    }
  }
  return null
}

export async function continueGroupToNextSeason(
  db: D1Database,
  sourceGroupId: string,
  ownerUserId: string,
  canSeePilot: boolean,
): Promise<ContinueSeasonResult> {
  const source = await db
    .prepare(
      `SELECT
         id, name, competition_id, owner_user_id,
         points_exact, points_winner, points_penalty, points_classified,
         predictions_visibility, double_match_enabled, max_members, join_requests_enabled
       FROM groups
       WHERE id = ? AND deleted_at IS NULL`,
    )
    .bind(sourceGroupId)
    .first<SourceGroup>()

  if (!source) return { ok: false, error: 'Grupo não encontrado', status: 404 }
  if (source.owner_user_id !== ownerUserId) {
    return { ok: false, error: SEASON_CONTINUE_OWNER_ONLY, status: 403 }
  }

  const next = await findNextSeasonCompetition(db, source.competition_id)
  if (!next || (next.visibility === 'pilot' && !canSeePilot)) {
    return { ok: false, error: SEASON_CONTINUE_NO_NEXT, status: 404 }
  }

  let created = false
  let successorId = await findSuccessorGroupId(db, source.id)
  let inviteCode: string | null = null
  let publicId: string | null = null

  if (!successorId) {
    const createdGroup = await createSuccessorGroup(db, source, next, ownerUserId)
    if (!createdGroup) {
      successorId = await findSuccessorGroupId(db, source.id)
      if (!successorId) {
        const owned = await db
          .prepare(`SELECT ${ACTIVE_GROUPS_OWNED_COUNT_SQL} AS n`)
          .bind(ownerUserId)
          .first<{ n: number }>()
        if ((owned?.n ?? 0) >= MAX_ACTIVE_GROUPS_OWNED) {
          return { ok: false, error: OWNED_CAP_ERROR, status: 409 }
        }
        return { ok: false, error: CREATE_MEMBERSHIP_CAP_ERROR, status: 409 }
      }
    } else {
      created = true
      successorId = createdGroup.id
      inviteCode = createdGroup.invite_code
      publicId = createdGroup.public_id
    }
  }

  const successor = await db
    .prepare(
      `SELECT id, name, competition_id, invite_code, public_id
       FROM groups WHERE id = ? AND deleted_at IS NULL`,
    )
    .bind(successorId)
    .first<{
      id: string
      name: string
      competition_id: string
      invite_code: string
      public_id: string
    }>()

  if (!successor) return { ok: false, error: 'Grupo não encontrado', status: 404 }

  const { results: members } = await db
    .prepare(
      `SELECT gm.user_id
       FROM group_members gm
       WHERE gm.group_id = ? AND gm.user_id != ? AND ${notBannedSql('gm')}
         AND NOT EXISTS (
           SELECT 1 FROM group_members existing
           WHERE existing.group_id = ? AND existing.user_id = gm.user_id
         )
         AND NOT EXISTS (
           SELECT 1 FROM group_season_invites i
           WHERE i.target_group_id = ? AND i.user_id = gm.user_id
             AND i.status IN ('pending', 'ignored')
         )`,
    )
    .bind(source.id, ownerUserId, successor.id, successor.id)
    .all<{ user_id: string }>()

  const inviteUserIds: string[] = []
  if (members.length) {
    const statements = members.map((member) =>
      db
        .prepare(
          `INSERT INTO group_season_invites
             (id, source_group_id, target_group_id, user_id, status)
           VALUES (?, ?, ?, ?, 'pending')
           ON CONFLICT (target_group_id, user_id) WHERE status = 'pending' DO NOTHING`,
        )
        .bind(crypto.randomUUID(), source.id, successor.id, member.user_id),
    )
    await db.batch(statements)
    inviteUserIds.push(...members.map((m) => m.user_id))
  }

  return {
    ok: true,
    group: {
      id: successor.id,
      name: successor.name,
      competition_id: successor.competition_id,
      invite_code: inviteCode ?? successor.invite_code,
      public_id: publicId ?? successor.public_id,
    },
    created,
    inviteUserIds,
    next,
  }
}
