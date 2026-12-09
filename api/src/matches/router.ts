import type { D1Database } from '@cloudflare/workers-types'
import { Hono } from 'hono'
import type { Context } from 'hono'
import { requireAuth } from '../auth/middleware'
import { hasPilotAccess, isAdminUser } from '../auth/permissions'
import { preseasonPendingSql, registerPreseason } from '../competitions/preseason'
import { validateJson } from '../http/validateJson'
import { logError, logEvent, logRequestPerf } from '../observability'
import { createProviderHttpObserver } from '../observability/providerHttp'
import type { AppContext } from '../types'
import { mapSyncBodyError, syncBodySchema } from './writeSchemas'
import { defaultRoundSql, roundRuleBinds } from './defaultRound'
import { isEspnRefusal } from './espnAccess'
import { isEspnPrimaryCompetition } from './espnSync'
import { deferEspnWork } from './espnWork'
import { FootballDataQuotaError } from './footballDataQuota'
import { FootballDataSlotBusyError } from './providerBudget'
import { enqueueProviderWork } from './providerWork'
import { decidesOnPenalties, parsePenaltyPhases } from './penalties'
import { isKnockoutPhase, orderByRound, roundLabel } from './rounds'
import { scoreUnprocessedMatches } from './scoring'
import { syncFixtures } from './sync'
import { fetchTieMatches, indexTies, type TieMatch } from './ties'

const router = new Hono<AppContext>()

/**
 * Cache-Control da cópia guardada no cache de borda, pelo conteúdo da lista:
 *   - todos os jogos encerrados → 24h (a versão da competição muda a cada alteração exibida)
 *   - senão                     → 60s
 * A lista vazia também fica com o TTL curto para repovoar logo.
 */
function matchesCacheControl(matches: { status: string }[]): string {
  if (matches.length > 0 && matches.every((m) => m.status === 'finished')) {
    return 'public, max-age=86400'
  }
  return 'public, max-age=60'
}

const BROWSER_CACHE_CONTROL = 'private, max-age=60'

/** Visibilidade e versão monotônica da lista, lidas antes do cache de borda. */
export const COMPETITION_CACHE_STATE_SQL = `SELECT c.visibility, c.matches_version, ${preseasonPendingSql} AS preseason_pending
FROM competitions c
WHERE c.id = ?`

async function fetchCompetitionCacheState(db: D1Database, competitionId: string) {
  return db
    .prepare(COMPETITION_CACHE_STATE_SQL)
    .bind(competitionId)
    .first<{ visibility: string | null; matches_version: number; preseason_pending: number }>()
}

function matchesCacheKey(
  requestUrl: string,
  competitionId: string,
  filters: { round?: string; status?: string },
  matchesVersion: number | undefined,
): Request {
  const cacheUrl = new URL(requestUrl)
  cacheUrl.search = ''
  cacheUrl.searchParams.set('competition_id', competitionId)
  // Separa respostas com ordem e is_knockout do contrato antigo no cache.
  cacheUrl.searchParams.set('round_order', '1')
  if (filters.round) cacheUrl.searchParams.set('round', filters.round)
  if (filters.status) cacheUrl.searchParams.set('status', filters.status)
  cacheUrl.searchParams.set('matches_version', String(matchesVersion ?? 0))
  return new Request(cacheUrl)
}

function edgeCacheFor(isPilot: boolean): Cache | undefined {
  if (typeof caches === 'undefined' || isPilot) return undefined
  return (caches as unknown as { default: Cache }).default
}

function fromEdgeCache(cached: Response): Response {
  const response = new Response(cached.body, cached)
  response.headers.set('Cache-Control', BROWSER_CACHE_CONTROL)
  return response
}

/**
 * Guarda uma cópia da resposta no cache de borda, com o TTL pelo conteúdo da lista
 * (`matchesCacheControl`). O corpo de uma resposta só pode ser lido uma vez, então
 * a borda recebe um clone e o original segue para quem chamou. Uma resposta gerada
 * pelo Worker só chega à borda por este `put` explícito.
 */
function storeInEdgeCache(
  c: Context<AppContext>,
  cache: Cache,
  cacheKey: Request,
  response: Response,
  matches: { status: string }[],
) {
  const edgeCopy = response.clone()
  edgeCopy.headers.set('Cache-Control', matchesCacheControl(matches))
  c.executionCtx.waitUntil(cache.put(cacheKey, edgeCopy))
}

function buildMatchesQuery(competitionId: string, round?: string, status?: string) {
  let query = `
    SELECT
      m.id,
      m.start_time,
      m.status,
      m.postponed,
      m.locked_at,
      m.home_score,
      m.away_score,
      m.phase,
      m.round,
      m.group_name,
      m.leg,
      m.duration,
      m.penalty_winner,
      m.home_penalty_goals,
      m.away_penalty_goals,
      c.penalty_phases,
      ht.id         AS home_team_id,
      ht.name       AS home_team_name,
      ht.short_name AS home_team_short_name,
      ht.logo_url   AS home_team_logo,
      at.id         AS away_team_id,
      at.name       AS away_team_name,
      at.short_name AS away_team_short_name,
      at.logo_url   AS away_team_logo
    FROM matches m
    JOIN teams ht ON ht.id = m.home_team_id
    JOIN teams at ON at.id = m.away_team_id
    JOIN competitions c ON c.id = m.competition_id
    WHERE m.competition_id = ?
  `

  const params: string[] = [competitionId]

  if (round) {
    query += ` AND m.round = ?`
    params.push(round)
  }

  if (status) {
    query += ` AND m.status = ?`
    params.push(status)
  }

  query += ` ORDER BY m.group_name ASC NULLS LAST, m.start_time ASC, m.rowid ASC`

  return { query, params }
}

async function fetchMatches(
  db: D1Database,
  competitionId: string,
  round?: string,
  status?: string,
) {
  const { query, params } = buildMatchesQuery(competitionId, round, status)

  // default_round only makes sense for the unfiltered full list. With ?round or
  // ?status active the response is a subset, so a global default_round would be
  // unrelated to the matches actually returned — we skip computing/returning it.
  const hasFilters = Boolean(round) || Boolean(status)

  let results: { status: string }[]
  let defaultRound: string | null = null

  if (hasFilters) {
    const result = await db
      .prepare(query)
      .bind(...params)
      .all<{ status: string }>()
    results = result.results
  } else {
    const nowIso = new Date().toISOString()
    const batchResults = await db.batch([
      db.prepare(query).bind(...params),
      db.prepare(defaultRoundSql('?')).bind(...roundRuleBinds(nowIso), competitionId),
      db
        .prepare(
          `SELECT round FROM matches
           WHERE competition_id = ?
           ORDER BY start_time DESC
           LIMIT 1`,
        )
        .bind(competitionId),
    ])

    results = batchResults[0].results as { status: string }[]
    const activeRound = (batchResults[1].results as { round?: string }[])[0]?.round
    const lastRound = (batchResults[2].results as { round?: string }[])[0]?.round
    defaultRound = activeRound ?? lastRound ?? null
  }

  return { results, defaultRound, hasFilters }
}

function mapMatchesResponse(rows: Array<Record<string, unknown>>, tieMatches: TieMatch[]) {
  const ties = indexTies(tieMatches)
  return orderByRound(
    rows as (Record<string, unknown> & {
      round: string
      phase: string | null
      start_time: string
    })[],
  ).map((row) => {
    const { penalty_phases, ...rest } = row
    const tie = ties.get(row.id as string)
    return {
      ...rest,
      ...(tie ? { tie_role: tie.role } : {}),
      leg1_match_id: tie?.role === 'leg2' ? (tie.partner?.id ?? null) : null,
      round_label: roundLabel((rest.round as string | null) ?? ''),
      is_knockout: isKnockoutPhase(rest.phase as string | null),
      decides_on_penalties: decidesOnPenalties(
        tie?.role,
        parsePenaltyPhases(penalty_phases as string | null),
        (rest.phase as string | null) ?? null,
      ),
    }
  })
}

/**
 * GET /matches?competition_id=xxx[&round=xxx][&status=scheduled|finished]
 *
 * Jogos de uma competição com os times, na ordem das rodadas. Exige sessão.
 * Filtros opcionais: `round` (ex.: "1") e `status`.
 *
 * Resposta:
 * {
 *   matches: [
 *     {
 *       id, start_time, status, postponed, locked_at, home_score, away_score,
 *       phase, round, group_name, leg, duration,
 *       penalty_winner, home_penalty_goals, away_penalty_goals,
 *       home_team_id, home_team_name, home_team_short_name, home_team_logo,
 *       away_team_id, away_team_name, away_team_short_name, away_team_logo,
 *       tie_role?,            // 'leg1' | 'leg2' | 'single', só em jogo de mata-mata
 *       leg1_match_id,        // id da ida quando o jogo é a volta, senão null
 *       round_label,          // rótulo da rodada em PT-BR
 *       is_knockout,          // fase de mata-mata
 *       decides_on_penalties, // pode ir aos pênaltis (decidesOnPenalties); na volta, pelo agregado
 *     }
 *   ],
 *   default_round?: string | null // só sem filtros: a rodada aberta ou a mais recente
 * }
 *
 * Erros: 400 sem `competition_id` ou com `status` inválido; 404 em competição
 * piloto para quem não tem acesso; 500 em falha de leitura.
 *
 * Cache: a lista de competição pública fica no cache de borda, com a chave pelos
 * filtros e pela `matches_version` da competição. O navegador recebe sempre
 * `private, max-age=60`; competição piloto sai com `private, no-store`.
 */
async function handleGetMatches(c: Context<AppContext>) {
  const startedAt = Date.now()
  const competitionId = c.req.query('competition_id')
  const round = c.req.query('round')
  const status = c.req.query('status')

  if (!competitionId) {
    return c.json({ error: 'competition_id é obrigatório' }, 400)
  }

  const validStatuses = ['scheduled', 'finished']
  if (status && !validStatuses.includes(status)) {
    return c.json({ error: `status inválido. Use: ${validStatuses.join(', ')}` }, 400)
  }

  const db = c.env.DB

  try {
    const dbStartedAt = Date.now()
    const competition = await fetchCompetitionCacheState(db, competitionId)

    const isPilot = competition?.visibility === 'pilot'
    if (isPilot && !hasPilotAccess(c.get('userIdentity'), c.env)) {
      return c.json({ error: 'Competição não encontrada' }, 404)
    }

    if (competition?.preseason_pending) {
      c.header('Cache-Control', 'private, no-store')
      return c.json({ matches: [], ...(!round && !status ? { default_round: null } : {}) })
    }

    const cache = edgeCacheFor(isPilot)
    const cacheKey = matchesCacheKey(
      c.req.url,
      competitionId,
      { round, status },
      competition?.matches_version,
    )
    const cached = cache ? await cache.match(cacheKey) : undefined
    if (cached) {
      logEvent(c.env.AE, 'matches_cache', { blobs: ['hit', competitionId] })
      return fromEdgeCache(cached)
    }

    const { results, defaultRound, hasFilters } = await fetchMatches(
      db,
      competitionId,
      round,
      status,
    )
    const dbMs = Date.now() - dbStartedAt

    // Derive decides_on_penalties per match from the competition's penalty_phases
    // gate (parsed in TS — no SQL json_each) and strip the raw gate from the
    // payload. The frontend stays dumb: it only reads the boolean to decide
    // whether to show the penalty-winner pick.
    const rows = results as Array<Record<string, unknown>>
    const tieMatches = await fetchTieMatches(
      c.env.DB,
      competitionId,
      rows.map((r) => r.phase as string | null),
    )
    const matchesOut = mapMatchesResponse(rows, tieMatches)

    const response = c.json({
      matches: matchesOut,
      ...(hasFilters ? {} : { default_round: defaultRound }),
    })
    if (cache && results.length > 0) storeInEdgeCache(c, cache, cacheKey, response, results)
    response.headers.set('Cache-Control', isPilot ? 'private, no-store' : BROWSER_CACHE_CONTROL)

    const cacheCompetition = results.length > 0 ? competitionId : 'unknown'
    logEvent(c.env.AE, 'matches_cache', { blobs: ['miss', cacheCompetition] })

    logRequestPerf(c.env.AE, 'GET /matches', {
      status: 200,
      totalMs: Date.now() - startedAt,
      dbMs,
      rows: results.length,
      extra: {
        competition_id: competitionId,
        has_round_filter: Boolean(round),
        status_filter: status ?? 'all',
      },
    })

    return response
  } catch (error) {
    console.error('Erro ao buscar jogos:', error)
    return c.json({ error: 'Erro ao carregar jogos' }, 500)
  }
}

router.get('/', requireAuth, handleGetMatches)

/**
 * POST /matches/sync
 *
 * Ferramenta manual de seed e backfill: sincroniza os jogos de uma competição no D1
 * e pontua os encerrados. As competições ESPN-primárias vêm da ESPN; as demais, da
 * football-data.org, que exige `FOOTBALL_API_KEY`. Faz upsert da competição, dos
 * times e dos jogos, então pode ser chamado mais de uma vez. Só o admin.
 *
 * Body: { competition: string, season: number, matchday?: number, dates?: string[] }
 *   - `matchday`: rodada, só na football-data;
 *   - `dates`: datas YYYYMMDD do scoreboard, só na ESPN.
 *
 * Exemplo para a Copa do Mundo 2026, rodada 1:
 *   { "competition": "WC", "season": 2026, "matchday": 1 }
 *
 * Exemplo para todos os jogos de uma competição:
 *   { "competition": "WC", "season": 2026 }
 */
router.post(
  '/sync',
  requireAuth,
  async (c, next) => {
    if (!isAdminUser(c.get('userIdentity'), c.env)) {
      return c.json({ error: 'Você não tem permissão para sincronizar partidas' }, 403)
    }
    return next()
  },
  // Com `body: 'value'`, lista, número e `null` chegam ao schema e recebem a
  // mensagem de obrigatórios; só JSON malformado responde `Body JSON inválido`.
  validateJson(syncBodySchema, mapSyncBodyError, { body: 'value' }),
  async (c) => {
    const body = c.req.valid('json')
    const { competition, season, matchday, dates, preseason } = body

    if (preseason) {
      if (matchday !== undefined || dates !== undefined) {
        return c.json({ error: 'O cadastro de pré-temporada não recebe rodada ou datas de jogos.' }, 400)
      }
      const result = await registerPreseason(c.env.DB, competition, season, preseason.schedule_expected_on)
      if ('error' in result) return c.json({ error: result.error }, result.status)
      return c.json({ ok: true, competition: result.competition })
    }

    const apiKey = c.env.FOOTBALL_API_KEY
    if (!isEspnPrimaryCompetition(competition) && !apiKey) {
      return c.json({ error: 'FOOTBALL_API_KEY não configurada no servidor' }, 500)
    }

    try {
      const result = await syncFixtures({
        competitionCode: competition,
        season,
        matchday: matchday as number | undefined,
        dates,
        apiKey,
        db: c.env.DB,
        coordinate: true,
        onHttpAttempt: createProviderHttpObserver(c.env.AE, { context: 'sync' }),
        ae: c.env.AE,
      })
      await scoreUnprocessedMatches(result.competitionId, c.env.DB)
      const { pending, ...synced } = result
      if (pending) {
        await deferEspnWork(
          c.env.DB,
          {
            kind: 'manual',
            competitionCode: competition,
            season: String(season),
            competitionId: result.competitionId,
          },
          pending.dates,
          pending.error,
        )
        return c.json({
          ok: true,
          pending: true,
          pendingDates: pending.dates,
          synced,
          message:
            'Sync parcial: as datas pendentes ficam na fila e voltam quando a ESPN responder.',
        })
      }
      return c.json({ ok: true, synced })
    } catch (error) {
      if (isEspnRefusal(error)) {
        await deferEspnWork(
          c.env.DB,
          {
            kind: 'manual',
            competitionCode: competition,
            season: String(season),
            competitionId: '',
          },
          dates,
          error,
        )
        return c.json({
          ok: true,
          pending: true,
          message:
            error.reason === 'suspended'
              ? 'Sync agendado: a coleta da ESPN está suspensa até o operador retomá-la.'
              : 'Sync agendado: a ESPN está bloqueada ou sem vaga no orçamento e a coleta volta mais tarde.',
        })
      }
      // Sem vaga no orçamento, o trabalho não se perde: fica pendente na fila
      // durável e o cron drenador executa com o orçamento, na sua vez.
      if (error instanceof FootballDataSlotBusyError || error instanceof FootballDataQuotaError) {
        const quota = error instanceof FootballDataQuotaError
        await enqueueProviderWork(c.env.DB, [
          {
            kind: 'manual',
            competitionCode: competition,
            season: String(season),
            round: matchday !== undefined ? String(matchday) : '',
            // Cota esgotada informa quando a football-data volta; vaga cheia só espera a próxima janela.
            ...(quota ? { notBefore: error.retryAt, lastError: error.message } : {}),
          },
        ])
        return c.json({
          ok: true,
          pending: true,
          message: quota
            ? 'Sync agendado: a cota da football-data está esgotada e volta mais tarde.'
            : 'Sync agendado: o orçamento de chamadas está cheio neste minuto.',
        })
      }
      const message = error instanceof Error ? error.message : String(error)
      logError(c.env.AE, 'football_api_error', 'Erro no sync:', error, {
        blobs: ['sync_endpoint'],
      })
      return c.json({ error: `Erro ao sincronizar: ${message}` }, 500)
    }
  },
)

export { router as matchesRouter }
