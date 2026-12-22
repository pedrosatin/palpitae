import { Hono } from 'hono'
import { competitionStatusSql } from '../groups/competitionStatus'
import { normalizePublicId } from '../groups/joinRequests'
import { logEvent } from '../observability'
import { parseInviteCorrHash } from '../observability/inviteOAuthFunnel'
import {
  INVITE_CORR_HEADER,
  INVITE_OPEN_HEADER,
  INVITE_SESSION_HEADER,
  PROXY_SECRET_HEADER,
  sameSecret,
} from '../security/limits'
import type { AppContext } from '../types'

import { preseasonFields, preseasonPendingSql } from '../competitions/preseason'

const router = new Hono<AppContext>()

const INVITE_CODE_RE = /^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/

const CACHE_OK = 'public, max-age=300'
const CACHE_MISS = 'public, max-age=60'

type InvitePreviewRow = {
  group_name: string
  competition_name: string | null
  preseason_pending: number | null
  schedule_expected_on: string | null
  member_count: number
  admin_name: string | null
  points_exact: number | null
  points_winner: number | null
}

/**
 * Primeiro nome do dono do grupo. O visitante só precisa reconhecer quem o
 * convidou, então o nome completo fica para quem já entrou no grupo. Texto com
 * `@` nunca sai daqui, porque pode ser um e-mail usado como nome.
 */
export function publicAdminName(raw: string | null | undefined): string | null {
  const first = raw?.trim().split(/\s+/)[0] ?? ''
  if (!first || first.includes('@')) return null
  return first
}

/**
 * GET /public/invites/:code
 *
 * Dados do convite para quem ainda não entrou: a Pages Function de
 * `/convite/:code` monta as meta tags com eles e a página de convite da SPA
 * mostra o grupo ao visitante.
 *
 * Quem tem o código já pode entrar no grupo, então nome do grupo, campeonato,
 * total de membros, regra de pontuação e primeiro nome do dono não revelam nada
 * além do que o convite já dá. Ficam de fora ids, e-mails, demais membros,
 * palpites e limite de vagas.
 *
 * Response 200: { invite: { group_name, competition_name, member_count, admin_name, points_exact, points_winner } }
 * Response 404: código com formato inválido, inexistente ou de grupo excluído.
 */
router.get('/invites/:code', async (c) => {
  const code = c.req.param('code').trim().toUpperCase()

  if (!INVITE_CODE_RE.test(code)) {
    c.header('Cache-Control', CACHE_MISS)
    return c.json({ error: 'Convite não encontrado' }, 404)
  }

  let row: InvitePreviewRow | null
  try {
    row = await c.env.DB.prepare(
      `SELECT
         g.name AS group_name,
         c.name AS competition_name,
         ${preseasonPendingSql} AS preseason_pending,
         c.schedule_expected_on AS schedule_expected_on,
         (SELECT COUNT(*) FROM group_members gm WHERE gm.group_id = g.id) AS member_count,
         COALESCE(NULLIF(TRIM(p.nickname), ''), NULLIF(TRIM(u.user_name), '')) AS admin_name,
         g.points_exact AS points_exact,
         g.points_winner AS points_winner
       FROM groups g
       LEFT JOIN competitions c ON g.competition_id = c.id
       LEFT JOIN users u ON u.id = g.owner_user_id
       LEFT JOIN profiles p ON p.user_id = g.owner_user_id
       WHERE g.invite_code = ? AND g.deleted_at IS NULL AND (c.visibility IS NULL OR c.visibility != 'pilot')`,
    )
      .bind(code)
      .first<InvitePreviewRow>()
  } catch (error) {
    console.error('[public] Error loading invite preview:', error)
    c.header('Cache-Control', 'no-store')
    return c.json({ error: 'Erro ao carregar convite' }, 500)
  }

  if (!row) {
    c.header('Cache-Control', CACHE_MISS)
    return c.json({ error: 'Convite não encontrado' }, 404)
  }

  c.header('Cache-Control', CACHE_OK)
  return c.json({
    invite: {
      group_name: row.group_name,
      competition_name: row.competition_name ?? null,
      ...preseasonFields(row),
      member_count: Number(row.member_count) || 0,
      admin_name: publicAdminName(row.admin_name),
      points_exact: row.points_exact ?? null,
      points_winner: row.points_winner ?? null,
    },
  })
})

type GroupLinkPreviewRow = {
  group_name: string
  competition_name: string | null
  preseason_pending: number | null
  schedule_expected_on: string | null
  member_count: number
  join_requests_enabled: number
}

/**
 * GET /public/groups/:publicId
 *
 * Prévia do link de pedido de entrada. Só nome do grupo, campeonato e total de
 * membros — sem nomes, sem código de convite, sem pontuação. Identificador
 * inválido ou grupo excluído responde 404 genérico.
 *
 * Response 200: { group: { group_name, competition_name, member_count, join_requests_enabled } }
 */
router.get('/groups/:publicId', async (c) => {
  const publicId = normalizePublicId(c.req.param('publicId'))
  if (!publicId) {
    c.header('Cache-Control', CACHE_MISS)
    return c.json({ error: 'Grupo não encontrado' }, 404)
  }

  let row: GroupLinkPreviewRow | null
  try {
    row = await c.env.DB.prepare(
      `SELECT
         g.name AS group_name,
         c.name AS competition_name,
         ${preseasonPendingSql} AS preseason_pending,
         c.schedule_expected_on AS schedule_expected_on,
         (SELECT COUNT(*) FROM group_members gm WHERE gm.group_id = g.id) AS member_count,
         g.join_requests_enabled AS join_requests_enabled
       FROM groups g
       LEFT JOIN competitions c ON g.competition_id = c.id
       WHERE g.public_id = ? AND g.deleted_at IS NULL
         AND (c.visibility IS NULL OR c.visibility != 'pilot')`,
    )
      .bind(publicId)
      .first<GroupLinkPreviewRow>()
  } catch (error) {
    console.error('[public] Error loading group link preview:', error)
    c.header('Cache-Control', 'no-store')
    return c.json({ error: 'Erro ao carregar grupo' }, 500)
  }

  if (!row) {
    c.header('Cache-Control', CACHE_MISS)
    return c.json({ error: 'Grupo não encontrado' }, 404)
  }

  c.header('Cache-Control', CACHE_OK)
  return c.json({
    group: {
      group_name: row.group_name,
      competition_name: row.competition_name ?? null,
      ...preseasonFields(row),
      member_count: Number(row.member_count) || 0,
      join_requests_enabled: Boolean(row.join_requests_enabled),
    },
  })
})

/**
 * GET /public/competitions
 *
 * Competições em que um usuário comum consegue criar bolão: as públicas que não
 * terminaram, como o modal "Criar grupo" lista a partir de `GET /competitions`.
 * O workflow `landing-catalog.yml` confere o catálogo da landing contra esta
 * lista (`web/scripts/catalog-verify.mjs`), para a landing não anunciar
 * competição em piloto ou encerrada. Os nomes já aparecem no modal "Criar grupo"
 * para qualquer usuário logado, e competição em piloto não sai daqui.
 *
 * Response 200: { competitions: [{ slug, name }] }, em ordem de nome.
 */
router.get('/competitions', async (c) => {
  try {
    const result = await c.env.DB.prepare(
      `SELECT c.slug, c.name
       FROM competitions c
       WHERE c.visibility = 'public'
         AND ${competitionStatusSql('c', 'c', 'c.id')} != 'finished'
       ORDER BY c.name ASC`,
    ).all<{ slug: string; name: string }>()
    c.header('Cache-Control', CACHE_OK)
    return c.json({ competitions: result.results.map(({ slug, name }) => ({ slug, name })) })
  } catch (error) {
    console.error('[public] Error loading competitions:', error)
    c.header('Cache-Control', 'no-store')
    return c.json({ error: 'Erro ao carregar competições' }, 500)
  }
})

/**
 * POST /public/invite-opens
 *
 * Conta uma abertura de `/convite/:code`. Quem chama é a Pages Function, que já
 * filtrou crawlers e pré-busca. O segredo barra a chamada direta à API, e a marca
 * `X-Palpitae-Invite-Open`, que o proxy público remove, barra quem passa por
 * `/api/*`. Sem o segredo configurado, a rota fica fechada.
 *
 * O pedido não carrega código nem dado de quem abriu. O evento grava o tipo, o
 * hash anônimo da correlação de 24 h (`X-Palpitae-Invite-Corr`) e, se a Function
 * viu cookie de sessão, a marca `ja_autenticado`.
 *
 * Response 204: abertura registrada. Response 403: marca ausente, ou segredo ausente ou errado.
 */
router.post('/invite-opens', async (c) => {
  const expected = c.env.PROXY_SHARED_SECRET
  const provided = c.req.header(PROXY_SECRET_HEADER)
  const fromInviteFunction = c.req.header(INVITE_OPEN_HEADER) === '1'
  if (!fromInviteFunction || !expected || !provided || !(await sameSecret(provided, expected))) {
    return c.json({ error: 'Forbidden' }, 403)
  }

  const corr = parseInviteCorrHash(c.req.header(INVITE_CORR_HEADER))
  const alreadyAuthed = c.req.header(INVITE_SESSION_HEADER) === '1'
  logEvent(c.env.AE, 'invite_opened', {
    blobs: [corr, alreadyAuthed ? 'ja_autenticado' : ''],
  })
  return c.body(null, 204)
})

export { router as publicRouter }
