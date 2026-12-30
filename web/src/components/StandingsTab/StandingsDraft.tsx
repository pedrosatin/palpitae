import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import type { MemberPrediction } from '../GroupPicksTab/useGroupPicksTab'
import type { Match } from '../MatchCard/types'
import TeamCrest from '../TeamCrest'
import {
  applyDraftMatches,
  canStepScore,
  draftMatches,
  matchScore,
  missesLivePicks,
  setDraftScore,
  stepDraftRound,
  stepDraftScore,
  updateRoundDraft,
  type DraftMatch,
  type DraftScores,
  type ScoreSide,
} from '../../lib/standingsDraft'
import { computeStandings, type CompetitionType, type TeamStanding } from '../../lib/standings'
import StableLabel from '../StableLabel'
import { draftMoveSummary, draftPositionMoves, type DraftMove } from '../../lib/standingsDraftMoves'
import { applyCrowdPreset, applyRandomPreset } from '../../lib/standingsDraftPresets'
import { readStandingsDraft, writeStandingsDraft } from '../../lib/standingsDraftStorage'
import type { DraftShareContext } from '../../lib/standingsDraftShare'
import StandingsShare from './StandingsShare'
import type { PickScore } from '../../lib/standingsSimulation'
import styles from './StandingsDraft.module.css'

type RoundAction = 'picks' | 'crowd' | 'random' | 'clear'

const ROUND_ACTIONS = [
  { action: 'picks', label: 'Meus palpites' },
  { action: 'crowd', label: 'Galera' },
  { action: 'random', label: 'Sortear' },
  { action: 'clear', label: 'Limpar' },
] as const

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
  onStep: (score: PickScore, keyboard: boolean) => void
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
        onClick={(event) => {
          if (enabled) onStep(stepDraftScore(score, floor, side, delta), event.detail === 0)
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

function DraftGame({
  game,
  onStep,
}: {
  game: DraftMatch
  onStep: (score: PickScore, keyboard: boolean) => void
}) {
  const { match, pick, adjusted } = game
  const actual = matchScore(match)
  const floor = match.status === 'scheduled' ? ZERO : match.status === 'live' ? actual : null
  const statusParts =
    match.status === 'finished'
      ? ['Encerrado']
      : match.status === 'live'
        ? ['Ao vivo', actual ? scoreText(actual) : 'sem placar']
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
        {statusParts?.map((part) => (
          <span key={part}>{part}</span>
        ))}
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
    <p className={styles.summary}>
      <strong>Rascunho</strong>
      <span>não altera seus palpites</span>
      <span>
        {filled} de {open.length} jogos com placar
      </span>
      <span>
        {adjusted} {adjusted === 1 ? 'ajustado' : 'ajustados'}
      </span>
    </p>
  )
}

const REDUCED_MOTION = '(prefers-reduced-motion: reduce)'

const BURST_GAP_MS = 400
const SETTLE_MS = 100

function fadeIn(row: HTMLElement) {
  const tokens = getComputedStyle(row)
  return row.animate([{ opacity: 0.6 }, { opacity: 1 }], {
    duration: Number.parseFloat(tokens.getPropertyValue('--duration-collapse')),
    easing: tokens.getPropertyValue('--ease-out').trim(),
  })
}

function useDraftTable(moves: DraftMove[] | null) {
  const pane = useRef<HTMLDivElement>(null)
  const lastAdjustment = useRef(Number.NEGATIVE_INFINITY)
  const signal = useRef(true)
  const stopLanding = useRef<() => void>(undefined)

  const noteAdjustment = (kind: 'preset' | 'step' | 'keyboard') => {
    const now = performance.now()
    signal.current =
      kind === 'preset' || (kind === 'step' && now - lastAdjustment.current > BURST_GAP_MS)
    lastAdjustment.current = now
  }

  useLayoutEffect(() => {
    if (
      !signal.current ||
      !moves?.length ||
      !pane.current ||
      window.matchMedia(REDUCED_MOTION).matches
    )
      return
    const animations = Array.from(
      pane.current.querySelectorAll<HTMLElement>('[data-draft-moved]'),
      fadeIn,
    )
    return () => animations.forEach((animation) => animation.cancel())
  }, [moves])

  const jumpToRow = (key: string, keyboard: boolean) => {
    const box = pane.current
    const row = box
      ? Array.from(box.querySelectorAll<HTMLElement>('[data-draft-row]')).find(
          (candidate) => candidate.dataset.draftRow === key,
        )
      : undefined
    if (!box || !row) return
    stopLanding.current?.()
    const instant = keyboard || window.matchMedia(REDUCED_MOTION).matches
    const centered =
      box.scrollTop +
      row.getBoundingClientRect().top -
      box.getBoundingClientRect().top -
      (box.clientHeight - row.offsetHeight) / 2
    const top = Math.min(Math.max(centered, 0), box.scrollHeight - box.clientHeight)
    const stays = Math.abs(top - box.scrollTop) < 1
    const native = Reflect.has(box, 'onscrollend')
    box.scrollTo({ top, behavior: instant ? 'instant' : 'smooth' })
    if (instant) return
    if (stays) {
      fadeIn(row)
      return
    }
    const land = () => {
      stopLanding.current = undefined
      fadeIn(row)
    }
    if (native) {
      box.addEventListener('scrollend', land, { once: true })
      stopLanding.current = () => box.removeEventListener('scrollend', land)
      return
    }
    let lastTop = box.scrollTop
    let lastMove = performance.now()
    let frame = requestAnimationFrame(function watch(now) {
      if (box.scrollTop !== lastTop) {
        lastTop = box.scrollTop
        lastMove = now
      }
      const reached = Math.abs(box.scrollTop - top) < 1
      const idle = now - lastMove > SETTLE_MS
      if (reached || idle) land()
      else frame = requestAnimationFrame(watch)
    })
    stopLanding.current = () => cancelAnimationFrame(frame)
  }
  return { pane, jumpToRow, noteAdjustment }
}

const NO_MOVES = 'Nenhum time mudou de posição'

function moveLabel({ name, delta, zone }: DraftMove): string {
  const distance = Math.abs(delta)
  return `${name} ${delta > 0 ? 'sobe' : 'cai'} ${distance} ${distance === 1 ? 'posição' : 'posições'}${zone ? ` e ${zone}` : ''}`
}

function MoveSummary({
  moves,
  message,
  onJump,
  announceMoves,
}: {
  announceMoves: boolean
  moves: DraftMove[] | null
  message: string
  onJump: (row: string, keyboard: boolean) => void
}) {
  const { visible, overflow, overflowLabel } = draftMoveSummary(moves ?? [])
  const narrow = draftMoveSummary(moves ?? [], 1)
  const noMoves = moves?.length === 0
  const changes = noMoves
    ? NO_MOVES
    : [...visible.map(moveLabel), overflowLabel].filter(Boolean).join('. ')
  return (
    <div className={styles.moveSummary}>
      <span className="sr-only" role="status">
        {`${message} ${announceMoves ? changes : ''}`.trim()}
      </span>
      <div className={styles.moveLine} role="group" aria-label="Mudanças na tabela">
        {noMoves && <span>{NO_MOVES}</span>}
        {visible.length > 0 && <strong>Na tabela:</strong>}
        <div className={styles.moves}>
          {visible.map((move) => (
            <button
              key={move.row}
              type="button"
              className={styles.move}
              onClick={(event) => onJump(move.row, event.detail === 0)}
              aria-label={moveLabel(move)}
            >
              <span className={styles.moveTeam} title={move.name}>
                {move.name}
              </span>
              <span className={move.delta > 0 ? styles.moveUp : styles.moveDown}>
                {move.delta > 0 ? '▲' : '▼'}
                {Math.abs(move.delta)}
              </span>
              {move.zone && <span className={styles.moveZone}>{move.zone}</span>}
            </button>
          ))}
        </div>
        {narrow.overflow && (
          <span className={styles.overflowNarrow}>
            <span aria-hidden="true">{narrow.overflow}</span>
            <span className="sr-only">{narrow.overflowLabel}</span>
          </span>
        )}
        {overflow && (
          <span className={styles.overflowWide}>
            <span aria-hidden="true">{overflow}</span>
            <span className="sr-only">{overflowLabel}</span>
          </span>
        )}
      </div>
    </div>
  )
}

function RoundPanel({
  games,
  previous,
  next,
  onDraftChange,
  onRoundAction,
  crowdAvailable,
  message,
  moves,
  onJump,
  onReset,
  announceMoves,
  shared,
}: {
  announceMoves: boolean
  shared: boolean
  games: DraftMatch[]
  previous?: () => void
  next?: () => void
  onDraftChange: (game: DraftMatch, score: PickScore, keyboard: boolean) => void
  onRoundAction: (action: RoundAction) => void
  crowdAvailable: boolean
  message: string
  moves: DraftMove[] | null
  onJump: (row: string, keyboard: boolean) => void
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
          <StableLabel reserve={['Editar placares', 'Ver tabela']}>
            {expanded ? 'Ver tabela' : 'Editar placares'}
          </StableLabel>
        </button>
      </div>
      <MoveSummary moves={moves} message={message} announceMoves={announceMoves} onJump={onJump} />
      <div className={styles.panelBody} id={bodyId} tabIndex={0} role="region" aria-label={label}>
        <div className={styles.roundActions}>
          {ROUND_ACTIONS.filter(
            ({ action }) => !shared || action === 'random' || action === 'clear',
          ).map(({ action, label }) => (
            <button
              key={action}
              type="button"
              disabled={action === 'crowd' && !crowdAvailable}
              onClick={() => onRoundAction(action)}
            >
              {label}
            </button>
          ))}
        </div>
        <p className={styles.actionMessage}>{message}</p>
        <ul className={styles.games} role="list">
          {games.map((game) => (
            <DraftGame
              key={game.match.id}
              game={game}
              onStep={(score, keyboard) => onDraftChange(game, score, keyboard)}
            />
          ))}
        </ul>
        <button type="button" className={styles.reset} onClick={onReset}>
          {shared ? 'Voltar à simulação recebida' : 'Voltar tudo aos meus palpites'}
        </button>
      </div>
    </section>
  )
}

export default function StandingsDraft({
  matches,
  competitionMatches,
  picks,
  groupPredictions,
  groupRefreshing = false,
  defaultRound,
  storageKey,
  competitionType,
  competitionCode,
  renderTable,
  currentStandings,
  shareContext,
  sharedDraft,
}: {
  currentStandings: Map<string, TeamStanding[]>
  shareContext?: DraftShareContext
  sharedDraft?: DraftScores
  matches: Match[]
  competitionMatches: Match[]
  picks: ReadonlyMap<string, PickScore>
  groupPredictions: MemberPrediction[] | undefined
  groupRefreshing?: boolean
  defaultRound: string | null
  storageKey: string | null
  competitionType?: CompetitionType | null
  competitionCode?: string | null
  renderTable: (standings: Map<string, TeamStanding[]>, movedRows: ReadonlySet<string>) => ReactNode
}) {
  const [overrides, setOverrides] = useState(
    () => sharedDraft ?? (storageKey ? readStandingsDraft(storageKey) : new Map()),
  )
  const [selectedRound, setSelectedRound] = useState<string | null>(null)
  const [message, setMessage] = useState('')
  const [announceMoves, setAnnounceMoves] = useState(false)
  const [moves, setMoves] = useState<DraftMove[] | null>(null)
  const { pane, jumpToRow, noteAdjustment } = useDraftTable(moves)
  const games = draftMatches(matches, picks, overrides)
  const standings = computeStandings(applyDraftMatches(games), competitionCode)
  const rounds = [...new Set(matches.map((match) => match.round))]
  const round =
    [selectedRound, defaultRound].find((id) => id !== null && rounds.includes(id)) ?? rounds.at(-1)!
  const previous = stepDraftRound(rounds, round, -1)
  const next = stepDraftRound(rounds, round, 1)
  const roundGames = games
    .filter(({ match }) => match.round === round)
    .sort((a, b) => Number(a.match.status === 'finished') - Number(b.match.status === 'finished'))

  const updateDraft = (scores: DraftScores, kind: 'preset' | 'step' | 'keyboard' = 'preset') => {
    noteAdjustment(kind)
    const updated = computeStandings(
      applyDraftMatches(draftMatches(matches, picks, scores)),
      competitionCode,
    )
    setMoves(draftPositionMoves(standings, updated, competitionType, competitionCode))
    setAnnounceMoves(true)
    setOverrides(scores)
    if (storageKey) writeStandingsDraft(storageKey, scores)
  }
  const updateScore = (game: DraftMatch, score: PickScore, keyboard: boolean) => {
    setMessage('')
    const updated = new Map<string, PickScore | null>(overrides)
    setDraftScore(updated, game, score)
    updateDraft(updated, keyboard ? 'keyboard' : 'step')
  }

  const updateRound = (action: RoundAction) => {
    if (action === 'picks' || action === 'clear') {
      setMessage('')
      updateDraft(updateRoundDraft(overrides, roundGames, action))
      return
    }
    const result =
      action === 'crowd'
        ? applyCrowdPreset(overrides, roundGames, groupPredictions ?? [])
        : applyRandomPreset(overrides, roundGames, competitionMatches)
    setMessage(result.message)
    updateDraft(result.scores)
  }
  const selectRound = (id: string) => {
    setSelectedRound(id)
    setMessage('')
    setAnnounceMoves(false)
  }

  return (
    <>
      {shareContext && (
        <StandingsShare
          context={shareContext}
          games={games}
          current={currentStandings}
          standings={standings}
          round={round}
          roundLabel={roundGames[0].match.round_label}
        />
      )}
      <div className={styles.shell}>
        <DraftSummary games={games} />
        <div
          ref={pane}
          className={styles.tablePane}
          tabIndex={0}
          role="region"
          aria-label="Tabela simulada"
        >
          {renderTable(standings, new Set(moves?.map(({ row }) => row)))}
          <p className={styles.comparison}>± em relação à tabela Atual</p>
        </div>
        <RoundPanel
          games={roundGames}
          previous={previous !== round ? () => selectRound(previous) : undefined}
          next={next !== round ? () => selectRound(next) : undefined}
          onDraftChange={updateScore}
          onRoundAction={updateRound}
          crowdAvailable={
            groupPredictions !== undefined &&
            !(groupRefreshing && missesLivePicks(roundGames, groupPredictions))
          }
          message={message}
          announceMoves={announceMoves}
          shared={sharedDraft !== undefined}
          moves={moves}
          onJump={jumpToRow}
          onReset={() => {
            setMessage('')
            updateDraft(sharedDraft ?? new Map())
          }}
        />
      </div>
    </>
  )
}
