const LEFTOVER_ROUND_AGE_DAYS = 7

const DAY_MS = 24 * 60 * 60 * 1000

/** Corte em ISO 8601: jogos com `start_time` até aqui contam como antigos. */
export function leftoverCutoff(nowIso: string): string {
  return new Date(Date.parse(nowIso) - LEFTOVER_ROUND_AGE_DAYS * DAY_MS).toISOString()
}

const ROUND_ORDER = 'leftover ASC, last_start ASC, first_start DESC, round ASC'

/**
 * Rodadas candidatas, com `round`, `leftover` (0/1), `first_start` e `last_start`.
 *
 * `competitionSql` é a expressão da competição: `?` (bind do chamador), uma
 * subconsulta ou uma coluna correlacionada. Os binds da regra vêm antes, na
 * subconsulta `rule`, para que a ordem não dependa de onde o `?` cai no texto:
 * `...roundRuleBinds(now)` e depois os binds de `competitionSql`.
 */
function candidateRoundsSql(competitionSql: string, alias: string): string {
  const c = alias ? `${alias}.` : ''
  const from = alias ? `matches ${alias}` : 'matches'
  return `SELECT ${c}round AS round,
                 (2 * SUM(${c}start_time <= rule.cutoff) > COUNT(*)) AS leftover,
                 MIN(${c}start_time) AS first_start,
                 MAX(${c}start_time) AS last_start
          FROM (SELECT ? AS cutoff, ? AS now) rule
          JOIN ${from} ON ${c}competition_id = ${competitionSql}
          GROUP BY ${c}round
          HAVING MAX(${c}start_time) > rule.now`
}

/** Binds da regra, antes dos binds de `competitionSql`. */
export function roundRuleBinds(nowIso: string): [string, string] {
  return [leftoverCutoff(nowIso), nowIso]
}

/**
 * Consulta da rodada padrão: zero ou uma linha com `round`. Sem linha, o
 * chamador cai no último jogo da competição (fim de temporada).
 */
export function defaultRoundSql(competitionSql: string, alias = ''): string {
  return `SELECT round FROM (${candidateRoundsSql(competitionSql, alias)})
          ORDER BY ${ROUND_ORDER}
          LIMIT 1`
}

/**
 * Rodada padrão e rodadas que ficaram para trás com jogo futuro, numa varredura
 * só do índice da competição. Devolve `round` e `position`. A padrão tem
 * `position = 1`. As demais são as que ficaram para trás, menos a rodada padrão.
 * A padrão só fica para trás quando todas as candidatas ficaram.
 */
export function openRoundsSql(competitionSql: string, alias = ''): string {
  return `SELECT round, position FROM (
            SELECT round, leftover, ROW_NUMBER() OVER (ORDER BY ${ROUND_ORDER}) AS position
            FROM (${candidateRoundsSql(competitionSql, alias)})
          )
          WHERE position = 1 OR leftover = 1`
}
