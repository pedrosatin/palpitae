import type { Context } from 'hono'
import type { AppContext } from '../types'
import {
  getGroupMembership,
  groupMembershipStatement,
  isPilotBlocked,
  type GroupMembership,
} from './membership'

export async function requireGroupMembership(
  c: Context<AppContext, '/:id'>,
  reads?: (db: D1Database, groupId: string, userId: string) => D1PreparedStatement,
): Promise<
  | { error: Response }
  | {
      userId: string
      groupId: string
      db: D1Database
      membership: { role: string }
      rows: unknown[]
    }
> {
  const userId = c.get('userId')
  const groupId = c.req.param('id')
  const db = c.env.DB

  let membership: GroupMembership | null
  let rows: unknown[] = []
  if (reads) {
    const [member, read] = await db.batch([
      groupMembershipStatement(db, groupId, userId),
      reads(db, groupId, userId),
    ])
    membership = (member.results[0] as GroupMembership | undefined) ?? null
    rows = read.results
  } else {
    membership = await getGroupMembership(db, groupId, userId)
  }

  if (!membership || isPilotBlocked(c, membership.competition_visibility)) {
    return { error: c.json({ error: 'Grupo não encontrado' }, 404) }
  }

  return { userId, groupId, db, membership, rows }
}
