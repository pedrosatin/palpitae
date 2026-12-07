import { useId, useState, type ReactNode } from 'react'
import type { Match } from '../MatchCard/types'
import TeamCrest from '../TeamCrest'
import {
  applyDraftMatches,
  canStepScore,
  draftMatches,
  draftScore,
  matchScore,
  sameScore,
  stepDraftRound,
  stepDraftScore,
  updateRoundDraft,
  type DraftMatch,
  type DraftScores,
  type ScoreSide,
} from '../../lib/standingsDraft'
import { readStandingsDraft, writeStandingsDraft } from '../../lib/standingsDraftStorage'
import type { PickScore } from '../../lib/standingsSimulation'
import styles from './StandingsDraft.module.css'

const ZERO = { home: 0, away: 0 }
const TEAMS = ['home', 'away'] as const
const STEPS = [
  { delta: -1, glyph: '−', label: 'Menos' },
  { delta: 1, glyph: '+', label: 'Mais' },
] as const

function SimulatedScore({
  game,
  floor,
  side,
  onStep,
}: {
  game: DraftMatch
  floor: PickScore | null
  side: ScoreSide
  onStep: (score: PickScore) => void
}) {
  const { match, score } = game
  const team = match[`${side}_team_name`]
  const value = <span className={styles.score}>{score?.[side] ?? '–'}</span>
  if (floor === null) return value
  const buttons = STEPS.map(({ delta, glyph, label }) => {
    const enabled = canStepScore(score, floor, side, delta)
    return (
      <button
        key={delta}
        type="button"
        className={styles.step}
        aria-label={`${label} um gol do ${team}`}
        aria-disabled={!enabled}
        onClick={() => {
          if (enabled) onStep(stepDraftScore(score, floor, side, delta))
        }}
      >
        {glyph}
      </button>
    )
  })
  return (
    <div className={styles.stepper}>
      {buttons[0]}
      {value}
      {buttons[1]}
    </div>
  )
}

function scoreText(score: PickScore): string {
  return `${score.home}x${score.away}`
}

function DraftGame({ game, onStep }: { game: DraftMatch; onStep: (score: PickScore) => void }) {
  const { match, pick, adjusted } = game
  const actual = matchScore(match)
  const floor = match.status === 'scheduled' ? ZERO : match.status === 'live' ? actual : null
  const status =
    match.status === 'finished'
      ? 'Encerrado'
      : match.status === 'live'
        ? `Ao vivo · ${actual ? scoreText(actual) : 'sem placar'}`
        : null

  return (
    <li className={styles.game} aria-label={`${match.home_team_name} × ${match.away_team_name}`}>
      <div className={styles.teams}>
        {TEAMS.map((side) => (
          <div className={styles.team} key={side}>
            <div className={styles.teamLabel}>
              <TeamCrest
                src={match[`${side}_team_logo`]}
                shortName={match[`${side}_team_short_name`]}
                size="sm"
              />
              <span title={match[`${side}_team_name`]}>{match[`${side}_team_name`]}</span>
            </div>
            <SimulatedScore game={game} floor={floor} side={side} onStep={onStep} />
          </div>
        ))}
      </div>
      <div className={styles.gameInfo}>
        {status && <span>{status}</span>}
        <span>{pick ? `seu palpite ${scoreText(pick)}` : 'sem palpite'}</span>
        {adjusted && <span className={styles.adjusted}>ajustado</span>}
      </div>
    </li>
  )
}

function DraftSummary({ games }: { games: DraftMatch[] }) {
  const open = games.filter(({ match }) => match.status !== 'finished')
  const filled = open.filter(({ score }) => score !== null).length
  const adjusted = open.filter((game) => game.adjusted).length
  return (
    <p className={styles.summary} role="status">
      <strong>Rascunho</strong> · não altera seus palpites · {filled} de {open.length} jogos com
      placar · {adjusted} {adjusted === 1 ? 'ajustado' : 'ajustados'}
    </p>
  )
}

function RoundPanel({
  games,
  previous,
  next,
  onDraftChange,
  onRoundAction,
  onReset,
}: {
  games: DraftMatch[]
  previous?: () => void
  next?: () => void
  onDraftChange: (game: DraftMatch, score: PickScore) => void
  onRoundAction: (action: 'picks' | 'clear') => void
  onReset: () => void
}) {
  const [expanded, setExpanded] = useState(true)
  const bodyId = useId()
  const ongoing = games.some(({ match }) => match.status === 'live')
  const label = games[0].match.round_label
  return (
    <section className={styles.panel} data-expanded={expanded} aria-label="Placares da rodada">
      <div className={styles.panelHeader}>
        <button type="button" aria-label="Rodada anterior" disabled={!previous} onClick={previous}>
          ‹
        </button>
        <div className={styles.round}>
          <strong>{label}</strong>
          {ongoing && <small>em andamento</small>}
        </div>
        <button type="button" aria-label="Próxima rodada" disabled={!next} onClick={next}>
          ›
        </button>
        <button
          className={styles.toggle}
          type="button"
          aria-controls={bodyId}
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? 'Ver tabela' : 'Editar placares'}
        </button>
      </div>
      <div className={styles.panelBody} id={bodyId} tabIndex={0} role="region" aria-label={label}>
        <div className={styles.roundActions}>
          <button type="button" onClick={() => onRoundAction('picks')}>
            Meus palpites
          </button>
          <button type="button" onClick={() => onRoundAction('clear')}>
            Limpar
          </button>
        </div>
        <ul className={styles.games} role="list">
          {games.map((game) => (
            <DraftGame
              key={game.match.id}
              game={game}
              onStep={(score) => onDraftChange(game, score)}
            />
          ))}
        </ul>
        <button type="button" className={styles.reset} onClick={onReset}>
          Voltar tudo aos meus palpites
        </button>
      </div>
    </section>
  )
}

export default function StandingsDraft({
  matches,
  picks,
  defaultRound,
  storageKey,
  renderTable,
}: {
  matches: Match[]
  picks: ReadonlyMap<string, PickScore>
  defaultRound: string | null
  storageKey: string
  renderTable: (matches: Match[]) => ReactNode
}) {
  const [overrides, setOverrides] = useState(() => readStandingsDraft(storageKey))
  const [selectedRound, setSelectedRound] = useState<string | null>(null)
  const games = draftMatches(matches, picks, overrides)
  const rounds = [...new Set(matches.map((match) => match.round))]
  const round =
    [selectedRound, defaultRound].find((id) => id !== null && rounds.includes(id)) ?? rounds.at(-1)!
  const previous = stepDraftRound(rounds, round, -1)
  const next = stepDraftRound(rounds, round, 1)
  const roundGames = games
    .filter(({ match }) => match.round === round)
    .sort((a, b) => Number(a.match.status === 'finished') - Number(b.match.status === 'finished'))

  const updateDraft = (scores: DraftScores) => {
    setOverrides(scores)
    writeStandingsDraft(storageKey, scores)
  }
  const updateScore = (game: DraftMatch, score: PickScore) => {
    const updated = new Map(overrides)
    const id = game.match.id
    if (sameScore(draftScore(game.match, game.pick), score)) updated.delete(id)
    else updated.set(id, score)
    updateDraft(updated)
  }

  return (
    <div className={styles.shell}>
      <DraftSummary games={games} />
      <div className={styles.tablePane} tabIndex={0} role="region" aria-label="Tabela simulada">
        {renderTable(applyDraftMatches(games))}
        <p className={styles.comparison}>± em relação à tabela Atual</p>
      </div>
      <RoundPanel
        games={roundGames}
        previous={previous !== round ? () => setSelectedRound(previous) : undefined}
        next={next !== round ? () => setSelectedRound(next) : undefined}
        onDraftChange={updateScore}
        onRoundAction={(action) => updateDraft(updateRoundDraft(overrides, roundGames, action))}
        onReset={() => updateDraft(new Map())}
      />
    </div>
  )
}
