import type { D1Database } from '@cloudflare/workers-types'
import { decidesOnPenalties, parsePenaltyPhases } from './penalties'
import { isKnockoutPhase } from './rounds'
import { fetchTieMatches, indexTies, type TieInfo, type TieMatch } from './ties'

export function calculatePoints({
  actualHome,
  actualAway,
  predictedHome,
  predictedAway,
  pointsExact = 3,
  pointsWinner = 1,
}: {
  actualHome: number
  actualAway: number
  predictedHome: number
  predictedAway: number
  pointsExact?: number
  pointsWinner?: number
}): number {
  if (pointsExact > 0 && predictedHome === actualHome && predictedAway === actualAway)
    return pointsExact
  const actualWinner = actualHome > actualAway ? 'home' : actualHome < actualAway ? 'away' : 'draw'
  const predictedWinner =
    predictedHome > predictedAway ? 'home' : predictedHome < predictedAway ? 'away' : 'draw'
  return actualWinner === predictedWinner ? pointsWinner : 0
}

/**
 * Additive bonus for correctly calling the penalty-shootout winner. Independent
 * of the exact-score rule — it only requires predicting the draw (the regular
 * result) plus the right shootout winner. Returns pointsPenalty or 0.
 *
 * All conditions must hold:
 *   - the match is in an eligible (competition, phase) — gated upstream;
 *   - the match actually went to penalties (penaltyWinner != null);
 *   - the prediction was a draw (predictedHome === predictedAway);
 *   - the predicted shootout winner matches the actual one;
 *   - pointsPenalty > 0 (0 disables the bonus).
 *
 * Missing the shootout winner costs nothing (no penalization), just no bonus.
 */
export function calculatePenaltyBonus(
  predictedHome: number,
  predictedAway: number,
  predictedPenaltyWinner: 'home' | 'away' | null,
  penaltyWinner: 'home' | 'away' | null,
  pointsPenalty: number,
  eligible: boolean,
): number {
  if (!eligible || pointsPenalty <= 0) return 0
  if (penaltyWinner === null) return 0
  if (predictedHome !== predictedAway) return 0
  if (predictedPenaltyWinner === null) return 0
  return predictedPenaltyWinner === penaltyWinner ? pointsPenalty : 0
}

/**
 * Deriva quem avança num confronto de jogo único ou final.
 * Em caso de empate no tempo regulamentar e prorrogação, usa o vencedor nos pênaltis.
 */
export function resolveSingleMatchClassified(
  homeScore: number,
  awayScore: number,
  penaltyWinner: 'home' | 'away' | null,
): 'home' | 'away' | null {
  if (homeScore > awayScore) return 'home'
  if (awayScore > homeScore) return 'away'
  return penaltyWinner
}

/**
 * Devolve o classificado como 'home' ou 'away' do jogo de volta. O mandante da
 * volta é o visitante da ida.
 */
export function resolveTwoLegClassified(
  leg1: { homeScore: number; awayScore: number },
  leg2: { homeScore: number; awayScore: number; penaltyWinner: 'home' | 'away' | null },
): 'home' | 'away' | null {
  const home2Agg = leg2.homeScore + leg1.awayScore
  const away2Agg = leg2.awayScore + leg1.homeScore
  if (home2Agg > away2Agg) return 'home'
  if (away2Agg > home2Agg) return 'away'
  return leg2.penaltyWinner
}

/**
 * Devolve pointsClassified quando o classificado previsto coincide com o real,
 * e 0 nos outros casos.
 */
export function calculateClassifiedBonus(
  predictedClassified: 'home' | 'away' | null,
  actualClassified: 'home' | 'away' | null,
  pointsClassified: number,
  eligible: boolean,
): number {
  if (!eligible || pointsClassified <= 0 || !actualClassified || !predictedClassified) return 0
  return predictedClassified === actualClassified ? pointsClassified : 0
}

type UnscoredMatchRow = {
  id: string
  competition_id: string
  home_team_id: string
  away_team_id: string
  start_time: string
  home_score: number
  away_score: number
  penalty_winner: 'home' | 'away' | null
  phase: string | null
  leg: 1 | 2 | null
  penalty_phases: string
}

type PlannedMatch = UnscoredMatchRow & {
  prediction_count: number
}

type ScoredPredictionRow = {
  id: string
  match_id: string
  group_id: string
  user_id: string
  predicted_home_score: number
  predicted_away_score: number
  predicted_penalty_winner: 'home' | 'away' | null
  points_exact: number
  points_winner: number
  points_penalty: number
  points_classified: number
}

type TieMatchRow = TieMatch & {
  status: string
  home_score: number | null
  away_score: number | null
  penalty_winner: 'home' | 'away' | null
  scored_at: string | null
}

const TIE_MATCH_COLUMNS = ['status', 'home_score', 'away_score', 'penalty_winner', 'scored_at']

type Leg1PredictionInfo = {
  match_id: string
  group_id: string
  user_id: string
  predicted_home_score: number
  predicted_away_score: number
}

function predictionKey(matchId: string, groupId: string, userId: string): string {
  return `${matchId}:${groupId}:${userId}`
}

/** Pontos de um palpite no ranking. Exige o alias `p` para `predictions`. */
export const PREDICTION_POINTS_SQL = 'p.points_awarded + p.penalty_points + p.classified_points'

/** 1 quando o palpite cravou o placar. Exige os aliases `p` (`predictions`) e `g` (`groups`). */
export const EXACT_HIT_SQL =
  'CASE WHEN g.points_exact > g.points_winner AND p.points_awarded = g.points_exact THEN 1 ELSE 0 END'

/**
 * Grupo não excluído. A pontuação e o ranking param na exclusão: pontos e ranking de
 * um grupo excluído ficam como estavam.
 * Exige o alias `g` para `groups`.
 */
const ACTIVE_GROUP_SQL = 'g.deleted_at IS NULL'

/**
 * Ranking refeito do zero a partir dos palpites, para quando pontos saem do banco
 * (remoção de jogo). O upsert de `leaderboardRefreshStatement` só alcança quem ainda
 * tem palpite; sem zerar antes, quem palpitou só no jogo removido manteria os pontos.
 * Grupo excluído fica como está, como na pontuação.
 */
export function leaderboardRebuildStatements(db: D1Database, groupIds: string[]) {
  return [
    db
      .prepare(`UPDATE leaderboard SET total_points = 0, exact_hits = 0, last_updated = ?
      WHERE group_id IN (SELECT g.id FROM groups g WHERE g.id IN (SELECT value FROM json_each(?)) AND ${ACTIVE_GROUP_SQL})
        AND (total_points <> 0 OR exact_hits <> 0)`)
      .bind(new Date().toISOString(), JSON.stringify(groupIds)),
    leaderboardRefreshStatement(db, groupIds),
  ]
}

function leaderboardRefreshStatement(db: D1Database, groupIds: string[]) {
  return db
    .prepare(`INSERT INTO leaderboard (group_id, user_id, total_points, exact_hits, last_updated)
    SELECT g.id, json_extract(totals.value, '$[0]'), json_extract(totals.value, '$[1]'),
      json_extract(totals.value, '$[2]'), ?
    FROM json_each(?) AS targets CROSS JOIN groups g ON g.id = targets.value
    CROSS JOIN json_each((
      SELECT json_group_array(json_array(user_id, points, exacts)) FROM (
        SELECT p.user_id, SUM(${PREDICTION_POINTS_SQL}) AS points, SUM(${EXACT_HIT_SQL}) AS exacts
        FROM predictions p WHERE p.group_id = g.id GROUP BY p.user_id
      )
    )) AS totals
    WHERE ${ACTIVE_GROUP_SQL}
    ON CONFLICT (group_id, user_id) DO UPDATE SET total_points = excluded.total_points,
      exact_hits = excluded.exact_hits, last_updated = excluded.last_updated`)
    .bind(new Date().toISOString(), JSON.stringify(groupIds))
}

const UNCHANGED_RESULT_SQL = `EXISTS (SELECT 1 FROM matches WHERE id = ? AND status = 'finished'
    AND home_score = ? AND away_score = ? AND penalty_winner IS ?
    AND home_team_id = ? AND away_team_id = ? AND phase IS ? AND leg IS ? AND start_time = ?)
  AND NOT EXISTS (SELECT 1 FROM matches WHERE id = ?
    AND (status IS NOT ? OR home_score IS NOT ? OR away_score IS NOT ?
      OR home_team_id IS NOT ? OR away_team_id IS NOT ? OR phase IS NOT ?
      OR leg IS NOT ? OR start_time IS NOT ?))
  AND (? IS NULL OR EXISTS (SELECT 1 FROM matches WHERE id = ?))`

function unchangedResultBinds(m: UnscoredMatchRow, tie: TieInfo<TieMatchRow> | undefined) {
  const leg1 = tie?.role === 'leg2' ? tie.partner : null
  return [
    m.id,
    m.home_score,
    m.away_score,
    m.penalty_winner,
    m.home_team_id,
    m.away_team_id,
    m.phase,
    m.leg,
    m.start_time,
    leg1?.id ?? null,
    leg1?.status ?? null,
    leg1?.home_score ?? null,
    leg1?.away_score ?? null,
    leg1?.home_team_id ?? null,
    leg1?.away_team_id ?? null,
    leg1?.phase ?? null,
    leg1?.leg ?? null,
    leg1?.start_time ?? null,
    leg1?.id ?? null,
    leg1?.id ?? null,
  ]
}

/**
 * Palpites dos jogos informados, só de grupos não excluídos. Um jogo de volta
 * traz junto os palpites da ida, que decidem o classificado.
 */
async function fetchPredictions(
  db: D1Database,
  matchIds: string[],
): Promise<ScoredPredictionRow[]> {
  const { results } = await db
    .prepare(
      `SELECT p.id, p.match_id, p.group_id, p.user_id,
              p.predicted_home_score, p.predicted_away_score, p.predicted_penalty_winner,
              g.points_exact, g.points_winner, g.points_penalty, g.points_classified
       FROM predictions p
       JOIN groups g ON g.id = p.group_id AND ${ACTIVE_GROUP_SQL}
       WHERE p.match_id IN (SELECT value FROM json_each(?))`,
    )
    .bind(JSON.stringify(matchIds))
    .all<ScoredPredictionRow>()
  return results
}

/**
 * Volta já pontuada cuja ida está na lista de não pontuados: a ida teve o placar
 * corrigido depois da volta, então o classificado da volta precisa ser refeito.
 * Repontuar é idempotente: os pontos são gravados com SET e o ranking é a soma.
 */
function findLeg2ToRescore(
  unscored: PlannedMatch[],
  ties: Map<string, TieInfo<TieMatchRow>>,
): PlannedMatch[] {
  const unscoredIds = new Set(unscored.map((m) => m.id))
  const extra: PlannedMatch[] = []
  for (const m of unscored) {
    const tie = ties.get(m.id)
    const leg2 = tie?.partner
    if (tie?.role !== 'leg1' || !leg2 || unscoredIds.has(leg2.id)) continue
    if (leg2.status !== 'finished' || leg2.scored_at === null) continue
    if (leg2.home_score === null || leg2.away_score === null) continue
    unscoredIds.add(leg2.id)
    extra.push({
      ...leg2,
      home_score: leg2.home_score,
      away_score: leg2.away_score,
      penalty_phases: m.penalty_phases,
      prediction_count: m.prediction_count,
    })
  }
  return extra
}

function awaitsPenaltyWinner(m: UnscoredMatchRow, tie: TieInfo<TieMatchRow> | undefined): boolean {
  if (m.penalty_winner !== null) return false
  if (!decidesOnPenalties(tie?.role, parsePenaltyPhases(m.penalty_phases), m.phase)) return false
  if (tie?.role === 'leg2') {
    const leg1 = tie.partner
    if (leg1?.status !== 'finished' || leg1.home_score === null || leg1.away_score === null)
      return false
    return m.home_score + leg1.away_score === m.away_score + leg1.home_score
  }
  return m.home_score === m.away_score
}

/**
 * Pontos de classificado de um palpite. Só o jogo decisivo do confronto credita:
 * a volta no ida e volta, ou o jogo único. Vale em toda fase de mata-mata,
 * independente de `penalty_phases`. Sem palpite na ida, a volta não pontua.
 */
function evaluateClassifiedPointsForPrediction(
  matchCtx: UnscoredMatchRow,
  p: ScoredPredictionRow,
  tie: TieInfo<TieMatchRow> | undefined,
  leg1PredByKey: Map<string, Leg1PredictionInfo>,
): number {
  const pointsClassified = p.points_classified ?? 0
  const eligible = isKnockoutPhase(matchCtx.phase)
  const role = tie?.role ?? 'single'
  if (!eligible || pointsClassified <= 0 || role === 'leg1') return 0

  if (role === 'leg2') {
    const leg1 = tie?.partner
    if (
      !leg1 ||
      leg1.status !== 'finished' ||
      leg1.home_score === null ||
      leg1.away_score === null
    ) {
      return 0
    }
    const p1 = leg1PredByKey.get(predictionKey(leg1.id, p.group_id, p.user_id))
    if (!p1) return 0

    const actualClassified = resolveTwoLegClassified(
      { homeScore: leg1.home_score, awayScore: leg1.away_score },
      {
        homeScore: matchCtx.home_score,
        awayScore: matchCtx.away_score,
        penaltyWinner: matchCtx.penalty_winner,
      },
    )
    const predictedClassified = resolveTwoLegClassified(
      { homeScore: p1.predicted_home_score, awayScore: p1.predicted_away_score },
      {
        homeScore: p.predicted_home_score,
        awayScore: p.predicted_away_score,
        penaltyWinner: p.predicted_penalty_winner,
      },
    )
    return calculateClassifiedBonus(
      predictedClassified,
      actualClassified,
      pointsClassified,
      eligible,
    )
  }

  const actualClassified = resolveSingleMatchClassified(
    matchCtx.home_score,
    matchCtx.away_score,
    matchCtx.penalty_winner,
  )
  const predictedClassified = resolveSingleMatchClassified(
    p.predicted_home_score,
    p.predicted_away_score,
    p.predicted_penalty_winner,
  )
  return calculateClassifiedBonus(predictedClassified, actualClassified, pointsClassified, eligible)
}

const PREDICTIONS_PER_WRITE = 250
const MATCHES_PER_WRITE = 25
const PREDICTIONS_PER_STATEMENT = 1000

const PLAN_CALLS = 2
const WRITE_CALLS = 2

/** Chamadas abaixo das quais `scoreUnprocessedMatches` não começa: planejar e gravar uma vez. */
export const MIN_SCORING_CALLS = PLAN_CALLS + WRITE_CALLS

export type ScoringOutcome = {
  scored: number
  complete: boolean
}

type ScoringUnit = { matches: PlannedMatch[]; predictions: number }

type ScoredPoints = [id: string, points: number, penalty: number, classified: number]

function buildUnits(
  matches: PlannedMatch[],
  ties: Map<string, TieInfo<TieMatchRow>>,
): ScoringUnit[] {
  const units: ScoringUnit[] = []
  const unitByMatch = new Map<string, ScoringUnit>()
  for (const m of matches) {
    const partnerId = ties.get(m.id)?.partner?.id
    let unit = partnerId ? unitByMatch.get(partnerId) : undefined
    if (!unit) {
      unit = { matches: [], predictions: 0 }
      units.push(unit)
    }
    unit.matches.push(m)
    unit.predictions += m.prediction_count
    unitByMatch.set(m.id, unit)
  }
  return units
}

function packWrites(units: ScoringUnit[]): ScoringUnit[] {
  const writes: ScoringUnit[] = []
  let current: ScoringUnit | undefined
  for (const unit of units) {
    if (
      !current ||
      current.predictions + unit.predictions > PREDICTIONS_PER_WRITE ||
      current.matches.length + unit.matches.length > MATCHES_PER_WRITE
    ) {
      current = { matches: [], predictions: 0 }
      writes.push(current)
    }
    current.matches.push(...unit.matches)
    current.predictions += unit.predictions
  }
  return writes
}

type MatchToScore = {
  match: UnscoredMatchRow
  tie: TieInfo<TieMatchRow> | undefined
  decidesOnPenalties: boolean
}

/**
 * Pontos de um palpite: placar, bônus de pênaltis e classificado. O classificado
 * sai como 0 ou 1, e a gravação multiplica pelo valor do grupo naquele momento.
 */
function scorePrediction(
  ctx: MatchToScore,
  p: ScoredPredictionRow,
  leg1PredByKey: Map<string, Leg1PredictionInfo>,
): { points: number; penaltyPoints: number; classifiedPoints: number } {
  const { match, tie } = ctx
  const points = calculatePoints({
    actualHome: match.home_score,
    actualAway: match.away_score,
    predictedHome: p.predicted_home_score,
    predictedAway: p.predicted_away_score,
    pointsExact: p.points_exact,
    pointsWinner: p.points_winner,
  })

  const p1 =
    tie?.role === 'leg2' && tie.partner
      ? leg1PredByKey.get(predictionKey(tie.partner.id, p.group_id, p.user_id))
      : undefined
  const penaltyEligible = ctx.decidesOnPenalties && (tie?.role !== 'leg2' || Boolean(p1))
  const penaltyPoints = calculatePenaltyBonus(
    p.predicted_home_score + (p1?.predicted_away_score ?? 0),
    p.predicted_away_score + (p1?.predicted_home_score ?? 0),
    p.predicted_penalty_winner,
    match.penalty_winner,
    p.points_penalty,
    penaltyEligible,
  )

  const classifiedPoints = evaluateClassifiedPointsForPrediction(
    match,
    { ...p, points_classified: 1 },
    tie,
    leg1PredByKey,
  )
  return { points, penaltyPoints, classifiedPoints }
}

async function scorePredictions(
  db: D1Database,
  matches: UnscoredMatchRow[],
  ties: Map<string, TieInfo<TieMatchRow>>,
): Promise<{ pointsByMatch: Map<string, ScoredPoints[]>; affectedGroups: Set<string> }> {
  const toScore = new Map<string, MatchToScore>(
    matches.map((m) => {
      const tie = ties.get(m.id)
      const decides = decidesOnPenalties(tie?.role, parsePenaltyPhases(m.penalty_phases), m.phase)
      return [m.id, { match: m, tie, decidesOnPenalties: decides }]
    }),
  )
  const leg1Ids = Array.from(toScore.values()).flatMap(({ tie }) =>
    tie?.role === 'leg2' && tie.partner ? [tie.partner.id] : [],
  )
  const predictions = await fetchPredictions(
    db,
    Array.from(new Set([...toScore.keys(), ...leg1Ids])),
  )
  const leg1PredByKey = new Map(
    predictions.map((p) => [predictionKey(p.match_id, p.group_id, p.user_id), p]),
  )

  const pointsByMatch = new Map<string, ScoredPoints[]>()
  const affectedGroups = new Set<string>()
  for (const p of predictions) {
    const ctx = toScore.get(p.match_id)
    if (!ctx) continue

    const { points, penaltyPoints, classifiedPoints } = scorePrediction(ctx, p, leg1PredByKey)
    const scored = pointsByMatch.get(p.match_id) ?? []
    scored.push([p.id, points, penaltyPoints, classifiedPoints])
    pointsByMatch.set(p.match_id, scored)
    affectedGroups.add(p.group_id)
  }

  return { pointsByMatch, affectedGroups }
}

function rankingDeltaStatement(db: D1Database) {
  return db.prepare(
    `INSERT INTO leaderboard (group_id, user_id, total_points, exact_hits, last_updated)
     SELECT p.group_id, p.user_id,
       SUM(json_extract(scored.value, '$[1]') + json_extract(scored.value, '$[2]')
         + json_extract(scored.value, '$[3]') * g.points_classified
         - (${PREDICTION_POINTS_SQL})),
       SUM((CASE WHEN g.points_exact > g.points_winner
              AND json_extract(scored.value, '$[1]') = g.points_exact THEN 1 ELSE 0 END)
         - (${EXACT_HIT_SQL})), ?
     FROM json_each(?) AS scored
     JOIN predictions p ON p.id = json_extract(scored.value, '$[0]')
     JOIN groups g ON g.id = p.group_id AND ${ACTIVE_GROUP_SQL}
     WHERE ${UNCHANGED_RESULT_SQL}
     GROUP BY p.group_id, p.user_id
     ON CONFLICT (group_id, user_id) DO UPDATE SET
       total_points = total_points + excluded.total_points,
       exact_hits = exact_hits + excluded.exact_hits, last_updated = excluded.last_updated`,
  )
}

function writeStatements(
  db: D1Database,
  matches: UnscoredMatchRow[],
  ties: Map<string, TieInfo<TieMatchRow>>,
  pointsByMatch: Map<string, ScoredPoints[]>,
  withDelta: boolean,
): ReturnType<D1Database['prepare']>[] {
  const rankingDeltaStmt = rankingDeltaStatement(db)
  const updatePointsStmt = db.prepare(
    `UPDATE predictions SET points_awarded = json_extract(scored.value, '$[1]'),
       penalty_points = json_extract(scored.value, '$[2]'),
       classified_points = json_extract(scored.value, '$[3]')
         * (SELECT points_classified FROM groups WHERE id = predictions.group_id)
     FROM json_each(?) AS scored
     WHERE predictions.id = json_extract(scored.value, '$[0]') AND ${UNCHANGED_RESULT_SQL}
       AND EXISTS (SELECT 1 FROM groups g WHERE g.id = predictions.group_id AND ${ACTIVE_GROUP_SQL})`,
  )
  const markScoredStmt = db.prepare(
    `UPDATE matches SET scored_at = ? WHERE id = ? AND ${UNCHANGED_RESULT_SQL}`,
  )
  const now = new Date().toISOString()
  const statements: ReturnType<D1Database['prepare']>[] = []
  for (const m of matches) {
    const unchanged = unchangedResultBinds(m, ties.get(m.id))
    const scored = pointsByMatch.get(m.id) ?? []
    for (let i = 0; i < scored.length; i += PREDICTIONS_PER_STATEMENT) {
      const chunk = scored.slice(i, i + PREDICTIONS_PER_STATEMENT)
      const json = JSON.stringify(chunk)
      if (withDelta) statements.push(rankingDeltaStmt.bind(now, json, ...unchanged))
      statements.push(updatePointsStmt.bind(json, ...unchanged))
    }
    statements.push(markScoredStmt.bind(now, m.id, ...unchanged))
  }
  return statements
}

/**
 * Pontua os jogos de uma gravação num `batch` só (uma transação): pontos, `scored_at`
 * e ranking. Sem `rankingGroups` o ranking soma a diferença de pontos; com ele (união dos grupos da execução) é
 * refeito dos palpites e corrige qualquer desvio. A execução refaz na última gravação.
 */
async function scoreWrite(
  db: D1Database,
  matches: UnscoredMatchRow[],
  ties: Map<string, TieInfo<TieMatchRow>>,
  rankingGroups: Set<string> | null,
): Promise<Set<string>> {
  const { pointsByMatch, affectedGroups } = await scorePredictions(db, matches, ties)
  const statements = writeStatements(db, matches, ties, pointsByMatch, !rankingGroups)
  if (rankingGroups) {
    for (const id of affectedGroups) rankingGroups.add(id)
    if (rankingGroups.size > 0) {
      statements.push(leaderboardRefreshStatement(db, Array.from(rankingGroups)))
    }
  }
  await db.batch(statements)
  return affectedGroups
}

/**
 * Pontua os jogos encerrados sem `scored_at` da competição, do mais antigo para o
 * mais novo. O progresso é por jogo. Cada gravação fecha os jogos dela, e jogo
 * com `scored_at` não é refeito. Chamar de novo é seguro. Execuções simultâneas,
 * nova tentativa depois de uma gravação que falhou e correção de placar no meio
 * terminam com os pontos e o ranking de uma execução só sobre o resultado mais
 * recente.
 *
 * `maxCalls` limita as chamadas ao D1 desta execução. Quando a próxima gravação
 * não cabe, a função para com `complete: false` e os jogos que faltam ficam para
 * a execução seguinte. Sem `maxCalls` não há limite.
 */
export async function scoreUnprocessedMatches(
  competitionId: string,
  db: D1Database,
  maxCalls = Infinity,
): Promise<ScoringOutcome> {
  if (maxCalls < MIN_SCORING_CALLS) return { scored: 0, complete: false }

  const unscored = await db
    .prepare(
      `SELECT m.id, m.competition_id, m.home_team_id, m.away_team_id, m.start_time,
              m.home_score, m.away_score, m.penalty_winner, m.phase, m.leg, c.penalty_phases,
              (SELECT COUNT(*) FROM predictions p WHERE p.match_id = m.id) AS prediction_count
       FROM matches m
       JOIN competitions c ON c.id = m.competition_id
       WHERE m.competition_id = ?
         AND m.status = 'finished'
         AND m.scored_at IS NULL
         AND m.home_score IS NOT NULL
         AND m.away_score IS NOT NULL
       ORDER BY m.start_time, m.id`,
    )
    .bind(competitionId)
    .all<PlannedMatch>()

  if (unscored.results.length === 0) return { scored: 0, complete: true }

  // 2. Confrontos de mata-mata: cada jogo com o outro jogo do par, e a volta já
  // pontuada de uma ida que teve o placar corrigido. Jogo decisivo empatado sem o
  // vencedor dos pênaltis espera o provedor, sem scored_at.
  const tieMatches = await fetchTieMatches<TieMatchRow>(
    db,
    competitionId,
    unscored.results.map((m) => m.phase),
    TIE_MATCH_COLUMNS,
  )
  const ties = indexTies(tieMatches)
  const matchesToScore = [...unscored.results, ...findLeg2ToRescore(unscored.results, ties)].filter(
    (m) => !awaitsPenaltyWinner(m, ties.get(m.id)),
  )

  let calls = PLAN_CALLS
  let scored = 0
  const writes = packWrites(buildUnits(matchesToScore, ties))
  const touchedGroups = new Set<string>()
  for (const [i, write] of writes.entries()) {
    if (calls + WRITE_CALLS > maxCalls) return { scored, complete: false }
    const lastOfRun = i === writes.length - 1 || calls + 2 * WRITE_CALLS > maxCalls
    const affected = await scoreWrite(db, write.matches, ties, lastOfRun ? touchedGroups : null)
    for (const id of affected) touchedGroups.add(id)
    calls += WRITE_CALLS
    scored += write.matches.length
  }
  return { scored, complete: true }
}

/** Statements for an atomic group-rule change; other groups and scoring flags stay untouched. */
export async function classifiedRuleChangeStatements(
  db: D1Database,
  groupId: string,
  competitionId: string,
  pointsClassified: number,
) {
  const { results: matches } = await db
    .prepare(
      `SELECT id, competition_id, home_team_id, away_team_id, start_time, home_score, away_score,
            penalty_winner, phase, leg, status, scored_at FROM matches WHERE competition_id = ? ORDER BY id`,
    )
    .bind(competitionId)
    .all<TieMatchRow>()
  const ties = indexTies(matches)
  const { results: predictions } = await db
    .prepare(
      `SELECT p.id, p.match_id, p.group_id, p.user_id, p.predicted_home_score, p.predicted_away_score,
            p.predicted_penalty_winner, g.points_exact, g.points_winner, g.points_penalty, g.points_classified
     FROM predictions p JOIN groups g ON g.id = p.group_id WHERE p.group_id = ? ORDER BY p.id`,
    )
    .bind(groupId)
    .all<ScoredPredictionRow>()
  const leg1 = new Map(
    predictions.map((p) => [predictionKey(p.match_id, p.group_id, p.user_id), p]),
  )
  const matchMap = new Map(matches.map((m) => [m.id, m]))
  const updates: { id: string; points: number }[] = []
  for (const prediction of predictions) {
    const match = matchMap.get(prediction.match_id)
    if (
      !match ||
      match.status !== 'finished' ||
      match.home_score === null ||
      match.away_score === null ||
      !isKnockoutPhase(match.phase)
    )
      continue
    const points = evaluateClassifiedPointsForPrediction(
      {
        ...match,
        home_score: match.home_score,
        away_score: match.away_score,
        penalty_phases: '[]',
      },
      { ...prediction, points_classified: pointsClassified },
      ties.get(match.id),
      leg1,
    )
    updates.push({ id: prediction.id, points })
  }
  const matchFields = [
    'id',
    'competition_id',
    'home_team_id',
    'away_team_id',
    'start_time',
    'home_score',
    'away_score',
    'penalty_winner',
    'phase',
    'leg',
    'status',
  ] as const
  const pickFields = [
    'id',
    'match_id',
    'group_id',
    'user_id',
    'predicted_home_score',
    'predicted_away_score',
    'predicted_penalty_winner',
  ] as const
  const matchSnapshot = JSON.stringify(matches.map((m) => matchFields.map((field) => m[field])))
  const pickSnapshot = JSON.stringify(predictions.map((p) => pickFields.map((field) => p[field])))
  const guard = db
    .prepare(`SELECT CASE WHEN
    (SELECT json_group_array(json_array(${matchFields.join(', ')})) FROM (SELECT * FROM matches WHERE competition_id = ? ORDER BY id)) = ?
    AND (SELECT json_group_array(json_array(${pickFields.join(', ')})) FROM (SELECT * FROM predictions WHERE group_id = ? ORDER BY id)) = ?
    THEN 1 ELSE json_extract('{}', 'classified_snapshot_changed') END`)
    .bind(competitionId, matchSnapshot, groupId, pickSnapshot)
  return [
    guard,
    db
      .prepare(`UPDATE predictions SET classified_points = (
      SELECT json_extract(value, '$.points') FROM json_each(?) WHERE json_extract(value, '$.id') = predictions.id
    ) WHERE group_id = ? AND id IN (SELECT json_extract(value, '$.id') FROM json_each(?))`)
      .bind(JSON.stringify(updates), groupId, JSON.stringify(updates)),
    leaderboardRefreshStatement(db, [groupId]),
  ]
}
