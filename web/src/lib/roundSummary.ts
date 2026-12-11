import { formatPoints } from './formatPoints'
import type { Match } from '../components/MatchCard/types'
import { joinNames, type GroupMember } from './groupReminder'
import { isGroupStageRound } from './rounds'

/** Campos de um palpite que o resumo lê. Servem ao palpite próprio e ao do grupo. */
export interface RoundPick {
  match_id: string
  predicted_home_score: number
  predicted_away_score: number
  points_awarded: number
  penalty_points?: number | null
  classified_points?: number | null
  multiplier?: number | null
}

export interface GroupRoundPick extends RoundPick {
  user_id: string
}

export interface RoundScope {
  finished: Match[]
  postponed: number
}

/**
 * Jogos que o resumo da rodada considera. Devolve `null` quando a rodada não tem
 * resumo.
 *
 * A rodada tem resumo quando ao menos um jogo acabou e todos os outros estão
 * adiados. Jogo aberto, ao vivo ou remarcado para o futuro mantém a rodada em
 * andamento. Mata-mata fica de fora (ida e volta, pênaltis e fases sem número),
 * por decisão registrada na ADR-021.
 */
export function roundScope(roundMatches: Match[]): RoundScope | null {
  if (roundMatches.length === 0) return null
  if (!isGroupStageRound(roundMatches[0].round)) return null
  if (
    roundMatches.some(
      (m) => (m.tie_role && m.tie_role !== 'single') || Boolean(m.decides_on_penalties),
    )
  ) {
    return null
  }
  const finished = roundMatches.filter((m) => m.status === 'finished')
  const postponed = roundMatches.filter((m) => m.status !== 'finished' && Boolean(m.postponed))
  if (finished.length === 0 || finished.length + postponed.length !== roundMatches.length) {
    return null
  }
  return { finished, postponed: postponed.length }
}

/** Pontos do palpite no jogo, a mesma soma que o chip do card mostra. */
export function pickPoints(p: RoundPick): number {
  return (
    (p.points_awarded + (p.penalty_points ?? 0) + (p.classified_points ?? 0)) * (p.multiplier ?? 1)
  )
}

export interface RoundTally {
  points: number
  exact: number
  correct: number
  missed: number
}

/** Totais de um jogador nos jogos encerrados. `picks` pode trazer jogos de outras rodadas. */
export function tallyRound(finished: Match[], picks: RoundPick[], pointsExact: number): RoundTally {
  const byMatch = new Map(picks.map((p) => [p.match_id, p]))
  const tally: RoundTally = { points: 0, exact: 0, correct: 0, missed: 0 }
  for (const match of finished) {
    const pick = byMatch.get(match.id)
    if (!pick) {
      tally.missed += 1
      continue
    }
    tally.points += pickPoints(pick)
    if (match.home_score === null || match.away_score === null) continue
    const exact =
      pick.predicted_home_score === match.home_score &&
      pick.predicted_away_score === match.away_score
    if (exact && pointsExact > 0) {
      tally.exact += 1
    } else if (
      Math.sign(pick.predicted_home_score - pick.predicted_away_score) ===
      Math.sign(match.home_score - match.away_score)
    ) {
      tally.correct += 1
    }
  }
  return tally
}

const DOUBLE_MULTIPLIER = 2

export interface DoubledExact {
  match: Match
  points: number
}

export function doubledExact(
  finished: Match[],
  picks: RoundPick[],
  pointsExact: number,
): DoubledExact | null {
  if (pointsExact <= 0) return null
  const byMatch = new Map(picks.map((p) => [p.match_id, p]))
  for (const match of finished) {
    const pick = byMatch.get(match.id)
    if (!pick || pick.multiplier !== DOUBLE_MULTIPLIER) continue
    if (
      pick.predicted_home_score === match.home_score &&
      pick.predicted_away_score === match.away_score
    ) {
      return { match, points: pickPoints(pick) }
    }
  }
  return null
}

export function doubledExactText(hit: DoubledExact): string {
  const { match } = hit
  return `Você cravou o jogo em dobro: ${match.home_team_name} ${match.home_score} x ${match.away_score} ${match.away_team_name}, ${pointsLabel(hit.points)}`
}

export interface RoundStanding extends RoundTally {
  user_id: string
  display: string
  position: number
  isYou: boolean
}

/**
 * Classificação da rodada entre os membros. Só os jogos encerrados contam, então um
 * palpite de jogo ainda aberto nunca entra, mesmo que a resposta o traga. Quem não
 * palpitou fica com 0. Empata em pontos, desempata por placares exatos e depois pelo
 * nome, só para fixar a ordem. A colocação ignora esse desempate.
 */
export function rankRound(
  finished: Match[],
  picks: GroupRoundPick[],
  members: GroupMember[],
  selfUserId: string,
  pointsExact: number,
): RoundStanding[] {
  const finishedIds = new Set(finished.map((m) => m.id))
  const byUser = new Map<string, GroupRoundPick[]>()
  for (const p of picks) {
    if (!finishedIds.has(p.match_id)) continue
    byUser.set(p.user_id, [...(byUser.get(p.user_id) ?? []), p])
  }

  const rows = members.map((m) => ({
    user_id: m.user_id,
    display: m.display,
    isYou: m.user_id === selfUserId,
    ...tallyRound(finished, byUser.get(m.user_id) ?? [], pointsExact),
  }))
  rows.sort(
    (a, b) =>
      b.points - a.points || b.exact - a.exact || a.display.localeCompare(b.display, 'pt-BR'),
  )

  return rows.map((row) => ({
    ...row,
    position: rows.findIndex((r) => r.points === row.points) + 1,
  }))
}

/** Quem fez a maior pontuação da rodada. Vazio quando ninguém pontuou. */
export function roundLeaders(standings: RoundStanding[]): RoundStanding[] {
  const top = standings[0]
  if (!top || top.points <= 0) return []
  return standings.filter((s) => s.points === top.points)
}

/**
 * Quem ficou por último na rodada. Vazio em grupo solo, quando todos empatam ou
 * quando ninguém pontuou (aí também não há rei).
 */
export function roundLanterns(standings: RoundStanding[]): RoundStanding[] {
  if (standings.length < 2) return []
  const top = standings[0]
  const last = standings[standings.length - 1]
  if (!top || !last || top.points <= 0 || top.points === last.points) return []
  return standings.filter((s) => s.points === last.points)
}

/** Quem cravou ao menos um placar na rodada, do maior número de exatos para o menor. */
export function roundExactScorers(standings: RoundStanding[]): RoundStanding[] {
  return standings
    .filter((s) => s.exact > 0)
    .sort(
      (a, b) =>
        b.exact - a.exact || a.display.localeCompare(b.display, 'pt-BR'),
    )
}

export const STREAK_BADGE_MIN = 3

export function streakLabel(streak: number): string {
  return `${streak} ${streak === 1 ? 'rodada seguida' : 'rodadas seguidas'} com pelo menos 80% dos jogos exigidos palpitados`
}

export const STREAK_HELP =
  'A sequência conta rodadas encerradas com palpites em pelo menos 80% dos jogos exigidos, arredondado para cima: 8 de 10 ou 4 de 5. Abaixo disso, quebra. Rodadas abertas ou sem jogos exigidos não contam nem quebram. Não dá pontos extras.'

const ZOAR_NAMES = 3

export function pointsLabel(n: number): string {
  return `${formatPoints(n)} ${n === 1 ? 'ponto' : 'pontos'}`
}

function youFirstNames(rows: RoundStanding[]): string[] {
  const ordered = [...rows.filter((r) => r.isYou), ...rows.filter((r) => !r.isYou)]
  return ordered.map((r) => (r.isYou ? 'você' : r.display))
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1)
}

/**
 * Frase do destaque da rodada. Empate lista até 3 nomes e some o resto em "e mais N".
 * Quem vê a tela aparece primeiro, como "você".
 */
export function highlightText(leaders: RoundStanding[]): string | null {
  if (leaders.length === 0) return null
  const subject = joinNames(youFirstNames(leaders), ZOAR_NAMES)
  const verb = leaders.length === 1 ? 'levou' : 'dividiram'
  return capitalize(
    `${subject} ${verb} o título de rei da rodada, com ${pointsLabel(leaders[0].points)}`,
  )
}

export function roundHeadline(standings: RoundStanding[] | null, own: RoundTally): string {
  if (!standings) return `Você fez ${pointsLabel(own.points)}`
  const parts: string[] = []
  const leaders = roundLeaders(standings)
  if (leaders.length > 0) {
    const names = joinNames(youFirstNames(leaders), ZOAR_NAMES)
    parts.push(`${leaders.length === 1 ? 'Rei' : 'Reis'}: ${names}`)
  }
  const exact = roundExactScorers(standings).length
  parts.push(exact === 0 ? 'ninguém cravou' : `${exact} ${exact === 1 ? 'cravou' : 'cravaram'}`)
  return capitalize(parts.join(' · '))
}

/**
 * Frase da lanterna. Empate no fundo lista até 3 nomes. Quem vê vem primeiro.
 */
export function lanternText(lanterns: RoundStanding[]): string | null {
  if (lanterns.length === 0) return null
  const subject = joinNames(youFirstNames(lanterns), ZOAR_NAMES)
  const verb = lanterns.length === 1 ? 'ficou' : 'ficaram'
  return capitalize(
    `${subject} ${verb} com a lanterna da rodada, com ${pointsLabel(lanterns[0].points)}`,
  )
}

/**
 * Frase de quem cravou placar. Sem cravada, devolve o estado vazio explícito.
 * Quem vê vem primeiro.
 */
export function exactScorersText(scorers: RoundStanding[]): string {
  if (scorers.length === 0) return 'Ninguém cravou o placar nesta rodada'
  const subject = joinNames(youFirstNames(scorers), ZOAR_NAMES)
  const total = scorers.reduce((sum, s) => sum + s.exact, 0)
  const exactLabel = `${formatPoints(total)} ${total === 1 ? 'placar exato' : 'placares exatos'}`
  const verb = scorers.length === 1 ? 'cravou' : 'cravaram'
  return capitalize(`${subject} ${verb} ${exactLabel}`)
}

/** Aviso do jogo adiado, como `1 jogo adiado ainda vale pontos`. */
export function postponedNotice(postponed: number): string | null {
  if (postponed <= 0) return null
  return postponed === 1
    ? '1 jogo adiado ainda vale pontos'
    : `${postponed} jogos adiados ainda valem pontos`
}
