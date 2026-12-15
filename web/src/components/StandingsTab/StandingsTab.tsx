import { useQuery } from '@tanstack/react-query'
import { type MouseEvent, type ReactNode, useState } from 'react'
import { trackEvent } from '../../analytics/ga'
import {
  competitionMatchesQueryOptions,
  matchesQueryErrorMessage,
} from '../../lib/competitionMatches'
import { groupPredictionsQueryOptions } from '../../lib/groupPredictions'
import {
  type CompetitionType,
  type TeamStanding,
  computeStandings,
  isGeneralRanking,
  isLeagueTable,
  isStandingsTabEligible,
  standingsBucket,
} from '../../lib/standings'
import {
  type PickScore,
  type SimulatedMatches,
  applyPicksToMatches,
  positionDeltas,
} from '../../lib/standingsSimulation'
import { type StandingsZone, standingsZoneAt, standingsZones } from '../../lib/standingsZones'
import { draftRowKey } from '../../lib/standingsDraftMoves'
import type { readStandingsDraftShare } from '../../lib/standingsDraftShare'
import { standingsDraftKey } from '../../lib/standingsDraftStorage'
import ErrorState from '../ErrorState'
import type { GroupPicksResponse } from '../GroupPicksTab/useGroupPicksTab'
import { type Match } from '../MatchCard/types'
import Modal from '../Modal'
import TeamCrest from '../TeamCrest'
import StandingsDraft from './StandingsDraft'
import styles from './StandingsTab.module.css'

export {
  type CompetitionType,
  type FormEntry,
  type TeamStanding,
  FORM_SIZE,
  GENERAL_RANKING,
  LEAGUE,
  computeStandings,
  isGeneralRanking,
  isLeagueTable,
  isStandingsTabEligible,
  standingsBucket,
} from '../../lib/standings'

const FORM_CLASS: Record<'v' | 'e' | 'd', string> = {
  v: styles.formWin,
  e: styles.formDraw,
  d: styles.formLoss,
}

const FORM_GLYPHS: Record<'v' | 'e' | 'd', string> = {
  v: '✓',
  e: '–',
  d: '✕',
}

interface StandingsTabProps {
  competitionId: string
  groupId?: string
  groupName?: string
  sharedDraft?: ReturnType<typeof readStandingsDraftShare>
  userId?: string
  competitionType?: CompetitionType | null
  competitionCode?: string | null
  predictionsHref?: string
  onOpenPredictions?: (event: MouseEvent<HTMLAnchorElement>) => void
}

function formatDay(iso: string): string {
  return new Date(iso).toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    timeZone: 'America/Sao_Paulo',
  })
}

function GroupMatchesModal({
  selectedGroup,
  matches,
  onClose,
}: {
  selectedGroup: string | null
  matches: Match[]
  onClose: () => void
}) {
  const selectedMatches =
    selectedGroup === null
      ? []
      : matches
          .filter((m) => m.group_name === selectedGroup)
          .sort((a, b) => (a.start_time < b.start_time ? -1 : 1))

  return (
    <Modal
      isOpen={selectedGroup !== null}
      onClose={onClose}
      title={`Grupo ${selectedGroup}`}
      analyticsId="jogos_grupo"
    >
      <ul className={styles.matchList}>
        {selectedMatches.map((m) => (
          <li key={m.id} className={styles.matchItem}>
            <span className={styles.matchTeams}>
              {m.status === 'scheduled' ? (
                <>
                  {m.home_team_short_name} vs {m.away_team_short_name}
                </>
              ) : (
                <>
                  {m.home_team_short_name} {m.home_score ?? '–'} × {m.away_score ?? '–'}{' '}
                  {m.away_team_short_name}
                </>
              )}
            </span>
            <span className={styles.matchInfo}>{formatDay(m.start_time)}</span>
          </li>
        ))}
      </ul>
    </Modal>
  )
}

function DeltaMark({ delta }: { delta: number | undefined }) {
  if (!delta) {
    return (
      <span className={`${styles.delta} ${styles.deltaSame}`}>
        <span aria-hidden="true">=</span>
        <span className="sr-only">mesma posição</span>
      </span>
    )
  }
  const up = delta > 0
  const n = Math.abs(delta)
  return (
    <span className={`${styles.delta} ${up ? styles.deltaUp : styles.deltaDown}`}>
      <span aria-hidden="true">
        {up ? '▲' : '▼'}
        {n}
      </span>
      <span className="sr-only">
        {up ? 'sobe' : 'cai'} {n} {n === 1 ? 'posição' : 'posições'}
      </span>
    </span>
  )
}

const ZONE_CLASS: Record<StandingsZone['kind'], string> = {
  title: styles.zoneTitle,
  continental: styles.zoneContinental,
  relegation: styles.zoneRelegation,
}

function PositionCell({
  position,
  delta,
  zones,
}: {
  position: number
  delta: number | null
  zones: StandingsZone[]
}) {
  const zone = standingsZoneAt(zones, position)
  const className = zone
    ? `${styles.colPos} ${styles.zonedPosition} ${ZONE_CLASS[zone.kind]}`
    : styles.colPos
  return (
    <td className={className}>
      {position}
      {zone ? <span className="sr-only"> {zone.label}</span> : null}
      {delta !== null ? <DeltaMark delta={delta} /> : null}
    </td>
  )
}

function ZoneLegend({ zones }: { zones: StandingsZone[] }) {
  if (zones.length === 0) return null

  return (
    <ul className={styles.zoneLegend} role="list" aria-label="Zonas da classificação">
      {zones.map((zone) => (
        <li className={ZONE_CLASS[zone.kind]} key={zone.kind}>
          {zone.label}
        </li>
      ))}
    </ul>
  )
}

function StandingsTable({
  group,
  teams,
  deltas,
  zones,
  movedRows,
}: {
  group: string
  teams: TeamStanding[]
  zones: StandingsZone[]
  movedRows?: ReadonlySet<string>
  deltas?: Map<string, number>
}) {
  return (
    <div className={styles.tableWrap}>
      <table className={styles.table}>
        <thead>
          <tr>
            <th className={styles.colPos}>#</th>
            <th className={styles.colCrest} aria-hidden="true"></th>
            <th className={styles.colTeam}>Time</th>
            <th className={styles.num} title="Pontos">
              P
            </th>
            <th className={styles.num} title="Jogos">
              J
            </th>
            <th className={styles.num} title="Vitórias">
              V
            </th>
            <th className={styles.num} title="Empates">
              E
            </th>
            <th className={styles.num} title="Derrotas">
              D
            </th>
            <th className={`${styles.num} ${styles.extra}`} title="Gols pró">
              GP
            </th>
            <th className={`${styles.num} ${styles.extra}`} title="Gols contra">
              GC
            </th>
            <th className={`${styles.num} ${styles.extra}`} title="Saldo de gols">
              SG
            </th>
            <th
              className={`${styles.colForm} ${styles.extra}`}
              title="Resultados dos últimos 4 jogos"
            >
              Últimas 4
            </th>
          </tr>
        </thead>
        <tbody>
          {teams.map((t, i) => {
            const row = draftRowKey(group, t.team_id)
            return (
              <tr
                key={t.team_id}
                data-draft-row={movedRows && row}
                data-draft-moved={movedRows?.has(row) || undefined}
              >
                <PositionCell
                  position={i + 1}
                  delta={deltas ? (deltas.get(t.team_id) ?? 0) : null}
                  zones={zones}
                />
                <td className={styles.colCrest}>
                  <TeamCrest src={t.team_logo} shortName={t.team_short_name} size="sm" />
                </td>
                <td className={styles.colTeam} title={t.team_name}>
                  {t.team_name}
                </td>
                <td className={styles.points}>{t.p}</td>
                <td>{t.j}</td>
                <td>{t.v}</td>
                <td>{t.e}</td>
                <td>{t.d}</td>
                <td className={styles.extra}>{t.gf}</td>
                <td className={styles.extra}>{t.ga}</td>
                <td className={styles.extra}>{t.sg}</td>
                <td className={`${styles.colForm} ${styles.extra}`}>
                  <span className={styles.form}>
                    {t.form.map((f, fi) => (
                      <span
                        key={fi}
                        role="img"
                        aria-label={f.label}
                        title={f.label}
                        className={[
                          styles.formBadge,
                          FORM_CLASS[f.result],
                          fi === t.form.length - 1 ? styles.formLatest : '',
                        ].join(' ')}
                      >
                        <span aria-hidden="true">{FORM_GLYPHS[f.result]}</span>
                      </span>
                    ))}
                  </span>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

function GroupTitle({ group, onSelect }: { group: string; onSelect: (group: string) => void }) {
  if (isLeagueTable(group)) {
    return (
      <div className={`${styles.groupHeader} ${styles.groupHeaderStatic}`}>
        <span>Classificação</span>
      </div>
    )
  }
  if (isGeneralRanking(group)) {
    return (
      <div className={`${styles.groupHeader} ${styles.groupHeaderStatic}`}>
        <span>Ranking geral</span>
      </div>
    )
  }
  return (
    <button
      className={styles.groupHeader}
      onClick={() => {
        trackEvent('click_standings_ver_grupo', { group })
        onSelect(group)
      }}
    >
      <span>Grupo {group}</span>
      <span className={styles.groupHint}>ver jogos</span>
    </button>
  )
}

function selfPicks(data: GroupPicksResponse | undefined): Map<string, PickScore> {
  const picks = new Map<string, PickScore>()
  if (!data || !data.self_user_id) return picks
  for (const p of data.predictions) {
    if (p.user_id !== data.self_user_id) continue
    picks.set(p.match_id, { home: p.predicted_home_score, away: p.predicted_away_score })
  }
  return picks
}

const TABLE_MODES = [
  { mode: 'atual', label: 'Atual' },
  { mode: 'meus_palpites', label: 'Meus palpites' },
  { mode: 'simular', label: 'Simular' },
] as const
type TableMode = (typeof TABLE_MODES)[number]['mode']

function SimulationToggle({
  mode,
  canEdit,
  onChange,
}: {
  mode: TableMode
  canEdit: boolean
  onChange: (mode: TableMode) => void
}) {
  const options = canEdit ? TABLE_MODES : TABLE_MODES.slice(0, 2)
  return (
    <div className={styles.simToggle} role="group" aria-label="Qual tabela mostrar">
      {options.map((opt) => (
        <button
          key={opt.mode}
          type="button"
          className={styles.simOption}
          aria-pressed={mode === opt.mode}
          onClick={() => {
            if (mode === opt.mode) return
            trackEvent('click_standings_simular', { mode: opt.mode })
            onChange(opt.mode)
          }}
        >
          {opt.label}
        </button>
      ))}
    </div>
  )
}

function simulationNote(
  simulated: number,
  keptLive: number,
  unverifiedLive: number,
  withoutPick: number,
): string {
  const missing =
    withoutPick === 0
      ? ''
      : withoutPick === 1
        ? ' 1 jogo sem palpite fica de fora.'
        : ` ${withoutPick} jogos sem palpite ficam de fora.`

  const jogos = simulated === 1 ? '1 jogo' : `${simulated} jogos`
  const base =
    simulated > 0
      ? `Tabela se ${jogos} terminar${simulated === 1 ? '' : 'em'} como você palpitou.`
      : ''
  const liveNotes = [
    keptLive === 1
      ? '1 jogo ao vivo já passou do seu palpite; usamos o placar atual.'
      : keptLive > 1
        ? `${keptLive} jogos ao vivo já passaram do seu palpite; usamos o placar atual.`
        : '',
    unverifiedLive === 1
      ? '1 jogo ao vivo sem placar completo fica fora da simulação.'
      : unverifiedLive > 1
        ? `${unverifiedLive} jogos ao vivo sem placar completo ficam fora da simulação.`
        : '',
  ]
    .filter(Boolean)
    .join(' ')
  return [base, liveNotes, missing.trim()].filter(Boolean).join(' ')
}

function SimulationUI({
  canSimulate,
  canEdit,
  mode,
  onChange,
  showEmptySimulation,
  pending,
  error,
  simulation,
  predictionsHref,
  onOpenPredictions,
  onRetry,
}: {
  canSimulate: boolean
  canEdit: boolean
  mode: TableMode
  onChange: (mode: TableMode) => void
  showEmptySimulation: boolean
  pending: boolean
  error: boolean
  simulation: SimulatedMatches | null
  predictionsHref?: string
  onOpenPredictions?: (event: MouseEvent<HTMLAnchorElement>) => void
  onRetry: () => void
}) {
  const simulate = mode !== 'atual'
  return (
    <>
      {canSimulate ? (
        <div className={styles.simBar}>
          <SimulationToggle mode={mode} canEdit={canEdit} onChange={onChange} />
          {mode === 'meus_palpites' && !showEmptySimulation && !error ? (
            pending ? (
              <div className={`${styles.simBanner} ${styles.simBannerPending}`} role="status">
                <div className={styles.simBannerBody}>
                  <span className={styles.simBadge}>Atual</span>
                  <p className={styles.simNote}>Carregando seus palpites...</p>
                </div>
              </div>
            ) : simulation ? (
              <div className={styles.simBanner} role="status">
                <div className={styles.simBannerBody}>
                  <span className={styles.simBadge}>Simulação</span>
                  <p className={styles.simNote}>
                    {simulationNote(
                      simulation.simulated,
                      simulation.keptLive,
                      simulation.unverifiedLive,
                      simulation.withoutPick,
                    )}
                  </p>
                </div>
                {predictionsHref ? (
                  <a href={predictionsHref} onClick={onOpenPredictions} className={styles.simLink}>
                    Palpitar
                  </a>
                ) : null}
              </div>
            ) : null
          ) : null}
        </div>
      ) : null}

      {simulate && error ? (
        <div className={styles.simEmpty} role="alert">
          <p className={styles.simEmptyText}>Não deu para carregar seus palpites.</p>
          <button type="button" className={styles.simAction} onClick={onRetry}>
            Tentar novamente
          </button>
        </div>
      ) : showEmptySimulation ? (
        <div className={styles.simEmpty} role="status">
          <span className={styles.simBadge}>Simulação</span>
          <p className={styles.simEmptyText}>
            Você ainda não palpitou nos jogos que faltam. Faça seus palpites para ver como a tabela
            ficaria.
          </p>
          {predictionsHref ? (
            <a href={predictionsHref} onClick={onOpenPredictions} className={styles.simAction}>
              Ir para Palpitar
            </a>
          ) : null}
        </div>
      ) : null}
    </>
  )
}

function SimulationGroups({
  groups,
  competitionType,
  competitionCode,
  standings,
  simulatedStandings,
  movedRows,
  onSelectGroup,
}: {
  groups: string[]
  competitionType: StandingsTabProps['competitionType']
  competitionCode: StandingsTabProps['competitionCode']
  standings: Map<string, TeamStanding[]>
  simulatedStandings: Map<string, TeamStanding[]> | null
  movedRows?: ReadonlySet<string>
  onSelectGroup: (group: string) => void
}) {
  return groups.map((group) => {
    const current = standings.get(group)!
    const simulated = simulatedStandings?.get(group) ?? current
    const zones = standingsZones(competitionType, competitionCode, group)
    return (
      <div key={group} className={styles.group}>
        <GroupTitle group={group} onSelect={onSelectGroup} />
        {isGeneralRanking(group) ? (
          <p className={styles.incompleteNote} role="note">
            A ESPN não entrega grupos completos nesta fase. Este ranking junta todos os jogos e não
            é a classificação oficial dos grupos.
          </p>
        ) : null}
        <StandingsTable
          group={group}
          movedRows={movedRows}
          teams={simulated}
          deltas={simulatedStandings ? positionDeltas(current, simulated) : undefined}
          zones={zones}
        />
        <ZoneLegend zones={zones} />
      </div>
    )
  })
}

function compareStandingsGroups(a: string, b: string): number {
  const isNamedGroup = (group: string) => !isLeagueTable(group) && !isGeneralRanking(group)
  return Number(isNamedGroup(a)) - Number(isNamedGroup(b)) || a.localeCompare(b)
}

type RenderGroups = (
  projected: Map<string, TeamStanding[]> | null,
  movedRows?: ReadonlySet<string>,
) => ReactNode

function GroupStandings({
  competitionId,
  competitionType,
  competitionCode,
  groupId,
  groupName,
  userId,
  predictionsHref,
  onOpenPredictions,
  matches,
  tableMatches,
  standings,
  defaultRound,
  renderGroups,
}: StandingsTabProps & {
  matches: Match[]
  tableMatches: Match[]
  standings: Map<string, TeamStanding[]>
  defaultRound: string | null
  renderGroups: RenderGroups
}) {
  const [mode, setMode] = useState<TableMode>('atual')
  const picksQuery = useQuery({
    ...groupPredictionsQueryOptions<GroupPicksResponse>(groupId ?? ''),
    enabled: mode !== 'atual' && groupId !== undefined,
  })
  const canSimulate = groupId !== undefined && tableMatches.some((m) => m.status !== 'finished')
  const storageKey = groupId && userId ? standingsDraftKey(userId, groupId, competitionId) : null
  const activeMode = canSimulate ? mode : 'atual'
  const picks = selfPicks(activeMode === 'atual' ? undefined : picksQuery.data)
  const simulation =
    activeMode === 'meus_palpites' && picksQuery.data
      ? applyPicksToMatches(tableMatches, picks)
      : null
  const hasSimulationData =
    simulation !== null &&
    simulation.simulated + simulation.keptLive + simulation.unverifiedLive > 0
  const showEmptySimulation = simulation !== null && !hasSimulationData
  const simulatedStandings = hasSimulationData
    ? computeStandings(simulation.matches, competitionCode)
    : null
  const picksReady = !picksQuery.isPending && !picksQuery.isError
  const showDraft =
    !showEmptySimulation && activeMode === 'simular' && storageKey !== null && !picksQuery.isError
  const showProjected =
    !showEmptySimulation &&
    activeMode === 'meus_palpites' &&
    picksReady &&
    simulatedStandings !== null
  const showCurrentTable =
    !showEmptySimulation &&
    !picksQuery.isError &&
    (activeMode === 'atual' ||
      (activeMode === 'meus_palpites' && (picksQuery.isPending || !hasSimulationData)))

  return (
    <>
      <SimulationUI
        canSimulate={canSimulate}
        canEdit={storageKey !== null}
        mode={activeMode}
        onChange={setMode}
        showEmptySimulation={showEmptySimulation}
        pending={picksQuery.isPending}
        error={picksQuery.isError}
        simulation={simulation}
        predictionsHref={predictionsHref}
        onOpenPredictions={onOpenPredictions}
        onRetry={() => void picksQuery.refetch()}
      />
      {showDraft ? (
        <StandingsDraft
          key={storageKey}
          storageKey={storageKey}
          matches={tableMatches}
          competitionMatches={matches}
          picks={picks}
          groupPredictions={picksQuery.data?.predictions ?? []}
          defaultRound={defaultRound}
          competitionType={competitionType}
          competitionCode={competitionCode}
          renderTable={renderGroups}
          currentStandings={standings}
          shareContext={{ competitionId, competitionType, competitionCode, groupId, groupName }}
        />
      ) : showProjected ? (
        renderGroups(simulatedStandings)
      ) : showCurrentTable ? (
        renderGroups(null)
      ) : null}
    </>
  )
}

function SharedDraftSkeleton() {
  return (
    <div className={styles.root}>
      <div className={styles.sharePlaceholder} aria-hidden="true" />
      <div className={styles.sharedShell}>
        <p className={styles.loading} role="status">
          Carregando classificação...
        </p>
      </div>
    </div>
  )
}

export default function StandingsTab(props: StandingsTabProps) {
  const { competitionId, competitionType, competitionCode, groupId, groupName, sharedDraft } = props
  const matchesQuery = useQuery(competitionMatchesQueryOptions(competitionId))
  const [selectedGroup, setSelectedGroup] = useState<string | null>(null)

  if (matchesQuery.isPending) {
    if (sharedDraft) return <SharedDraftSkeleton />
    return <p className={styles.loading}>Carregando classificação...</p>
  }

  if (matchesQuery.isError) {
    return (
      <ErrorState
        message={matchesQueryErrorMessage(matchesQuery.error, true) ?? 'Erro ao carregar jogos'}
      />
    )
  }

  const { matches, default_round: defaultRound } = matchesQuery.data
  const tableMatches = matches.filter((m) => standingsBucket(m, competitionCode) !== null)
  const standings = computeStandings(tableMatches, competitionCode)
  const hasOpenMatches = tableMatches.some((m) => m.status !== 'finished')

  if (standings.size === 0) {
    return (
      <p className={styles.empty}>
        {isStandingsTabEligible(competitionType, competitionCode)
          ? 'Ainda não há jogos das fases de classificação para montar a tabela.'
          : 'Esta competição não tem fase de grupos.'}
      </p>
    )
  }

  const groups = [...standings.keys()].sort(compareStandingsGroups)
  const renderGroups: RenderGroups = (projected, movedRows) => (
    <SimulationGroups
      groups={groups}
      competitionType={competitionType}
      competitionCode={competitionCode}
      standings={standings}
      simulatedStandings={projected}
      movedRows={movedRows}
      onSelectGroup={setSelectedGroup}
    />
  )

  return (
    <div className={styles.root}>
      {sharedDraft ? (
        hasOpenMatches ? (
          <>
            {sharedDraft.scores === null && (
              <p className={styles.simEmpty} role="status">
                Não deu para ler este link. Você pode montar uma nova simulação.
              </p>
            )}
            <StandingsDraft
              storageKey={null}
              matches={tableMatches}
              competitionMatches={matches}
              picks={new Map()}
              groupPredictions={[]}
              defaultRound={sharedDraft.round ?? defaultRound}
              competitionType={competitionType}
              competitionCode={competitionCode}
              renderTable={renderGroups}
              currentStandings={standings}
              sharedDraft={sharedDraft.scores ?? new Map()}
              shareContext={{ competitionId, competitionType, competitionCode, groupId, groupName }}
            />
          </>
        ) : (
          <>
            <p className={styles.finishedNote} role="status">
              Este campeonato já terminou; não há jogos abertos para simular.
            </p>
            {renderGroups(null)}
          </>
        )
      ) : (
        <GroupStandings
          {...props}
          matches={matches}
          tableMatches={tableMatches}
          standings={standings}
          defaultRound={defaultRound}
          renderGroups={renderGroups}
        />
      )}
      <GroupMatchesModal
        selectedGroup={selectedGroup}
        matches={matches}
        onClose={() => setSelectedGroup(null)}
      />
    </div>
  )
}
