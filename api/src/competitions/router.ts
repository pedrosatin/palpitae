import { Hono } from 'hono'
import { requireAuth } from '../auth/middleware'
import { hasPilotAccess, isAdminUser } from '../auth/permissions'
import { competitionStatusSql } from '../groups/competitionStatus'
import { parsePenaltyPhases } from '../matches/penalties'
import type { AppContext } from '../types'
import { earlyTestingFromBody, toTestingNoticeFlag } from './testingNotice'

const router = new Hono<AppContext>()

/**
 * GET /competitions
 *
 * Lista as competições disponíveis para o usuário autenticado.
 * Competições com visibility 'pilot' aparecem apenas para o administrador e
 * para os convidados listados em PILOT_EMAILS.
 */
router.get('/', requireAuth, async (c) => {
  const db = c.env.DB
  const canSeePilot = hasPilotAccess(c.get('userIdentity'), c.env)

  try {
    const result = await db
      .prepare(
        `SELECT
           c.id, c.name, c.slug, c.season, c.penalty_phases, c.visibility, c.testing_notice,
           CASE
             WHEN ${competitionStatusSql('c', 'c', 'c.id')} = 'finished' THEN 'finished'
             WHEN EXISTS (
               SELECT 1 FROM matches m
               WHERE m.competition_id = c.id AND m.status = 'finished'
             ) THEN 'ongoing'
             ELSE c.status
           END AS status
         FROM competitions c
         ORDER BY c.name ASC`,
      )
      .all<Record<string, unknown>>()

    const visibleRows = canSeePilot
      ? result.results
      : result.results.filter((row) => row.visibility !== 'pilot')

    const competitions = visibleRows.map(
      ({ penalty_phases, visibility: _visibility, testing_notice, ...rest }) => ({
        ...rest,
        has_penalty_phases: parsePenaltyPhases(penalty_phases as string | null).length > 0,
        testing_notice: toTestingNoticeFlag(testing_notice),
      }),
    )

    c.header('Cache-Control', 'private, no-store')

    return c.json({ competitions })
  } catch (error) {
    console.error('Error fetching competitions:', error)
    return c.json({ error: 'Erro ao carregar competições' }, 500)
  }
})

async function readPromoteBody(c: {
  req: { header: (name: string) => string | undefined; json: () => Promise<unknown> }
}): Promise<unknown> {
  const contentType = c.req.header('content-type') ?? ''
  if (!contentType.includes('application/json')) return null
  try {
    return await c.req.json()
  } catch {
    return null
  }
}

/**
 * POST /competitions/:id/promote
 *
 * Promove manualmente uma competição para visibilidade pública.
 * Restrito ao administrador configurado em ADMIN_EMAIL (e ADMIN_GOOGLE_SUB, se definido).
 */
router.post('/:id/promote', requireAuth, async (c) => {
  if (!isAdminUser(c.get('userIdentity'), c.env)) {
    return c.json({ error: 'Apenas o administrador pode promover competições' }, 403)
  }

  const idOrSlug = c.req.param('id')
  const db = c.env.DB
  const earlyTesting = earlyTestingFromBody(await readPromoteBody(c))

  try {
    const existing = await db
      .prepare('SELECT id, slug FROM competitions WHERE id = ? OR slug = ?')
      .bind(idOrSlug, idOrSlug)
      .first<{ id: string; slug: string }>()

    if (!existing) {
      return c.json({ error: 'Competição não encontrada' }, 404)
    }

    await db
      .prepare(
        'UPDATE competitions SET visibility = ?, testing_notice = ? WHERE id = ?',
      )
      .bind('public', earlyTesting ? 1 : 0, existing.id)
      .run()

    return c.json({
      ok: true,
      competition: {
        id: existing.id,
        slug: existing.slug,
        visibility: 'public',
        testing_notice: earlyTesting,
      },
    })
  } catch (error) {
    console.error('Error promoting competition:', error)
    return c.json({ error: 'Erro ao promover competição' }, 500)
  }
})

router.post('/:id/clear-testing-notice', requireAuth, async (c) => {
  if (!isAdminUser(c.get('userIdentity'), c.env)) {
    return c.json({ error: 'Apenas o administrador pode alterar o aviso em teste' }, 403)
  }

  const idOrSlug = c.req.param('id')
  const db = c.env.DB

  try {
    const existing = await db
      .prepare('SELECT id, slug, testing_notice FROM competitions WHERE id = ? OR slug = ?')
      .bind(idOrSlug, idOrSlug)
      .first<{ id: string; slug: string; testing_notice: number }>()

    if (!existing) {
      return c.json({ error: 'Competição não encontrada' }, 404)
    }

    await db
      .prepare('UPDATE competitions SET testing_notice = 0 WHERE id = ?')
      .bind(existing.id)
      .run()

    return c.json({
      ok: true,
      competition: {
        id: existing.id,
        slug: existing.slug,
        testing_notice: false,
      },
    })
  } catch (error) {
    console.error('Error clearing testing notice:', error)
    return c.json({ error: 'Erro ao retirar aviso em teste' }, 500)
  }
})

router.post('/:id/demote', requireAuth, async (c) => {
  if (!isAdminUser(c.get('userIdentity'), c.env)) {
    return c.json({ error: 'Apenas o administrador pode despromover competições' }, 403)
  }

  const idOrSlug = c.req.param('id')
  const db = c.env.DB

  try {
    const existing = await db
      .prepare('SELECT id, slug FROM competitions WHERE id = ? OR slug = ?')
      .bind(idOrSlug, idOrSlug)
      .first<{ id: string; slug: string }>()

    if (!existing) {
      return c.json({ error: 'Competição não encontrada' }, 404)
    }

    await db
      .prepare(
        "UPDATE competitions SET visibility = 'pilot', testing_notice = 0 WHERE id = ?",
      )
      .bind(existing.id)
      .run()

    return c.json({
      ok: true,
      competition: {
        id: existing.id,
        slug: existing.slug,
        visibility: 'pilot',
        testing_notice: false,
      },
    })
  } catch (error) {
    console.error('Error demoting competition:', error)
    return c.json({ error: 'Erro ao despromover competição' }, 500)
  }
})

export { router as competitionsRouter }
