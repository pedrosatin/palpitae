import { formatPoints } from '../../lib/formatPoints'
import { useCallback, useMemo, useState, type ComponentProps, type ReactNode } from 'react'
import { trackEvent } from '../../analytics/ga'
import { useGroupMembers } from '../../hooks/useGroupMembers'
import { usePeriodStandings } from '../../hooks/usePeriodStandings'
import { useLivePartial } from '../../hooks/useLivePartial'
import { useRoundStandings, type RoundStanding } from '../../hooks/useRoundStandings'
import {
  defaultTurnoId,
  formatMonthLabel,
  formatTurnoLabel,
  periodScopeText,
  type PeriodKind,
} from '../../lib/periodStandings'
import Avatar from '../Avatar'
import Button from '../Button'
import Collapse from '../Collapse'
import ErrorState from '../ErrorState'
import Select from '../Select'
import { SkeletonBlock, SkeletonRegion, SkeletonText, skeletonCount } from '../Skeleton'
import PeriodShare from './components/PeriodShare'
import { memberHighlights } from './memberHighlights'
import PredictionsModal from './PredictionsModal'
import styles from './LeaderboardTab.module.css'
import type { Member } from './types'

const COMPACT_ROWS = 8
const SKELETON_ROWS = 8
const MAX_SKELETON_ROWS = 14

interface LeaderboardTabProps {
  groupId: string
  currentUserId: string
  tiebreakNote?: string
  competitionType?: 'league' | 'cup' | null
  onOpenRules?: () => void
  compact?: boolean
  defaultExpanded?: boolean
  expectedRows?: number
  groupName?: string
  shareLink?: string | null
}

function roundKings(standings: RoundStanding[]): Set<string> {
  const top = Math.max(0, ...standings.map((standing) => standing.round_points))
  if (top === 0) return new Set()
  return new Set(
    standings.filter((standing) => standing.round_points === top).map((s) => s.user_id),
  )
}

function RoundPoints({ standing }: { standing: RoundStanding | undefined }) {
  if (!standing) {
    return (
      <>
        <span aria-hidden="true">–</span>
        <span className="sr-only">sem dados da rodada</span>
      </>
    )
  }
  const points = formatPoints(standing.round_points)
  return <>{standing.round_points > 0 ? `+${points}` : points}</>
}

function PositionChange({ change }: { change: number | null | undefined }) {
  if (!change) return null
  const up = change > 0
  const places = Math.abs(change)
  return (
    <span className={`${styles.positionChange} ${up ? styles.changeUp : styles.changeDown}`}>
      <span aria-hidden="true">
        {up ? '▲' : '▼'}
        {places}
      </span>
      <span className="sr-only">
        {` — ${up ? 'subiu' : 'caiu'} ${places} ${places === 1 ? 'posição' : 'posições'}`}
      </span>
    </span>
  )
}

function RankingHead({
  round,
  provisional = false,
}: {
  round: string | null | undefined
  provisional?: boolean
}) {
  return (
    <thead>
      <tr>
        <th className={styles.thPos}>
          <span aria-hidden="true">#</span>
          <span className="sr-only">Posição</span>
        </th>
        <th className={styles.thName}>Nome</th>
        {round !== null && (
          <th className={styles.thRound}>
            {round !== undefined && (
              <>
                <span aria-hidden="true">{provisional ? `R${round}*` : `R${round}`}</span>
                <span className="sr-only">
                  {provisional
                    ? `Pontos provisórios na rodada ${round}`
                    : `Pontos na rodada ${round}`}
                </span>
              </>
            )}
          </th>
        )}
        <th className={styles.thPts}>
          <span aria-hidden="true">Pts</span>
          <span className="sr-only">Pontos</span>
        </th>
        <th className={styles.thExact}>
          <span aria-hidden="true">Exat.</span>
          <span className="sr-only">Placares exatos</span>
        </th>
      </tr>
    </thead>
  )
}

function formatPartialUpdatedAt(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
}

interface RankingRowProps extends Omit<ComponentProps<'tr'>, 'children'> {
  position: ReactNode
  identity: ReactNode
  round?: ReactNode
  points?: ReactNode
  exact?: ReactNode
}

function RankingRow({ position, identity, round, points, exact, ...row }: RankingRowProps) {
  return (
    <tr {...row}>
      <td className={styles.tdPos}>{position}</td>
      <td className={styles.tdName}>
        <div className={styles.nameCell}>{identity}</div>
      </td>
      {round !== undefined && <td className={styles.tdRound}>{round}</td>}
      <td className={styles.tdPts}>{points}</td>
      <td className={styles.tdExact}>{exact}</td>
    </tr>
  )
}

const STATIC_IDENTITY = (
  <>
    <span className={styles.placeholderAvatar} />
    <span className={styles.placeholderName} />
  </>
)

const SKELETON_IDENTITY = (
  <>
    <SkeletonBlock className={`${styles.avatar} ${styles.placeholderAvatar}`} />
    <div className={styles.nameBody}>
      <span className={styles.nameLine}>
        <SkeletonText width="12ch" />
      </span>
    </div>
  </>
)

function PlaceholderTable({
  rows,
  round,
  identity = STATIC_IDENTITY,
}: {
  rows: number
  round: null | undefined
  identity?: ReactNode
}) {
  return (
    <div className={styles.root} aria-hidden="true">
      <table className={styles.table}>
        <RankingHead round={round} />
        <tbody>
          {Array.from({ length: rows }, (_, index) => (
            <RankingRow
              key={index}
              position={index + 1}
              identity={identity}
              round={round === null ? undefined : null}
            />
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function LeaderboardSkeleton({
  groupId,
  expectedRows,
  showTurno,
  label = 'Carregando classificação...',
}: {
  groupId: string
  expectedRows?: number
  showTurno?: boolean
  label?: string
}) {
  return (
    <SkeletonRegion scope={`ranking:${groupId}`} label={label}>
      {showTurno !== undefined && (
        <PeriodNav
          competitionType={null}
          showTurno={showTurno}
          viewKind="temporada"
          periods={null}
          activeTurno={null}
          activeMonth={null}
          loading={false}
          turnoChoice={null}
          onKind={() => {}}
          onTurno={() => {}}
          onMonth={() => {}}
        />
      )}
      <PlaceholderTable
        rows={skeletonCount(expectedRows, SKELETON_ROWS, MAX_SKELETON_ROWS)}
        round={undefined}
        identity={SKELETON_IDENTITY}
      />
    </SkeletonRegion>
  )
}

function CompactPlaceholder({ rows, hasMore }: { rows: number; hasMore: boolean }) {
  return (
    <>
      <p className="sr-only" role="status">
        Carregando classificação...
      </p>
      <PlaceholderTable rows={rows} round={undefined} />
      {hasMore && <div className={styles.placeholderMore} aria-hidden="true" />}
      <p className={styles.rulesNote} aria-hidden="true">
        <span>&nbsp;</span>
      </p>
    </>
  )
}

const CUP_WITHOUT_TURNO_NOTE =
  'Sem turno: esta competição não tem rodadas corridas.'
const LEAGUE_WITHOUT_TURNO_TEXT =
  'O turno aparece quando a tabela da competição tiver rodadas numeradas.'
const NO_MONTHS_TEXT = 'Pontos por mês aparecem depois que os primeiros jogos forem pontuados.'
const NO_SCORED_PERIOD_TEXT = 'Nenhum jogo deste recorte foi pontuado ainda.'
const PERIOD_ERROR_TEXT = 'Não foi possível carregar este recorte. Tente de novo mais tarde.'

interface PeriodNavProps {
  competitionType: 'league' | 'cup' | null
  showTurno: boolean
  viewKind: PeriodKind
  periods: ReturnType<typeof usePeriodStandings>['data']
  activeTurno: 'turno-1' | 'turno-2' | null
  activeMonth: string | null
  loading: boolean
  turnoChoice: 'turno-1' | 'turno-2' | null
  onKind: (kind: PeriodKind) => void
  onTurno: (turnoId: 'turno-1' | 'turno-2') => void
  onMonth: (monthId: string) => void
  share?: ReactNode
}

function PeriodNav({
  competitionType,
  showTurno,
  viewKind,
  periods,
  activeTurno,
  activeMonth,
  loading,
  turnoChoice,
  onKind,
  onTurno,
  onMonth,
  share,
}: PeriodNavProps) {
  const kinds: { kind: PeriodKind; label: string }[] = [
    { kind: 'temporada', label: 'Temporada' },
    { kind: 'mes', label: 'Mês' },
  ]
  if (showTurno) kinds.splice(1, 0, { kind: 'turno', label: 'Turno' })

  const scope = activeTurno !== null ? periodScopeText(activeTurno, periods?.turno ?? null) : null

  return (
    <div className={styles.periodNav}>
      <div role="group" aria-label="Recorte do ranking" className={styles.periodToggle}>
        {kinds.map((option) => (
          <button
            key={option.kind}
            type="button"
            className={styles.periodOption}
            aria-pressed={viewKind === option.kind}
            onClick={() => onKind(option.kind)}
          >
            {option.label}
          </button>
        ))}
      </div>
      {competitionType === 'cup' && viewKind === 'mes' && (
        <p className={styles.periodNote}>{CUP_WITHOUT_TURNO_NOTE}</p>
      )}
      {viewKind === 'turno' && showTurno && (loading || (periods?.turno && activeTurno)) && (
        <div role="group" aria-label="Qual turno" className={styles.periodToggle}>
          {(['turno-1', 'turno-2'] as const).map((turnoId) => (
            <button
              key={turnoId}
              type="button"
              className={styles.periodOption}
              aria-pressed={(loading ? turnoChoice : activeTurno) === turnoId}
              onClick={() => onTurno(turnoId)}
            >
              {formatTurnoLabel(turnoId)}
            </button>
          ))}
        </div>
      )}
      {viewKind === 'mes' && (loading || (periods && periods.months.length > 0 && activeMonth)) && (
        <Select
          className={styles.periodSelect}
          aria-label="Mês do recorte"
          value={loading ? '' : (activeMonth ?? '')}
          disabled={loading}
          onChange={(event) => onMonth(event.target.value)}
        >
          {loading ? (
            <option value="">Carregando meses...</option>
          ) : (
            periods?.months.map((month) => (
              <option key={month} value={month}>
                {formatMonthLabel(month)}
              </option>
            ))
          )}
        </Select>
      )}
      {scope && <p className={styles.periodScope}>{scope}</p>}
      {viewKind === 'turno' && showTurno && loading && (
        <p className={styles.periodScope} aria-hidden="true">
          &nbsp;
        </p>
      )}
      {share}
    </div>
  )
}

interface PeriodBodyProps {
  standings: Record<string, { user_id: string; points: number; exact_hits: number }[]>
  period: string
  members: Member[]
  currentUserId: string
  compact: boolean
  expanded: boolean
  onOpenMember: (member: Member) => void
}

function PeriodBody({
  standings,
  period,
  members,
  currentUserId,
  compact,
  expanded,
  onOpenMember,
}: PeriodBodyProps) {
  const rows = standings[period] ?? []
  const memberByUser = useMemo(
    () => new Map(members.map((member) => [member.user_id, member])),
    [members],
  )
  if (rows.length > 0 && rows.every((row) => row.points === 0)) {
    return (
      <div className={styles.empty}>
        <p>{NO_SCORED_PERIOD_TEXT}</p>
      </div>
    )
  }
  const truncated = compact && !expanded && rows.length > COMPACT_ROWS
  const visibleRows = truncated ? rows.slice(0, COMPACT_ROWS) : rows
  const numberedRows = visibleRows.filter((row) => memberByUser.has(row.user_id))
  return (
    <div className={styles.root}>
      <table className={styles.table}>
        <RankingHead round={null} />
        <tbody>
          {numberedRows.map((row, index) => {
            const member = memberByUser.get(row.user_id)
            if (!member) return []
            const isSelf = member.user_id === currentUserId
            const ownerBadge = memberHighlights({
              isOwner: member.role === 'owner',
              isKing: false,
              streak: 0,
              exactHits: 0,
              unlikelyExact: false,
            })[0]
            return [
              <RankingRow
                key={row.user_id}
                className={isSelf ? styles.rowSelf : styles.row}
                onClick={() => onOpenMember(member)}
                title={`Ver palpites de ${member.display_name}`}
                position={index + 1}
                identity={
                  <>
                    <Avatar
                      name={member.display_name}
                      src={member.avatar_url}
                      className={styles.avatar}
                    />
                    <div className={styles.nameBody}>
                      <button
                        type="button"
                        className={styles.nameLine}
                        aria-label={`Ver palpites de ${member.display_name}${isSelf ? ' (você)' : ''}`}
                        onClick={(event) => {
                          event.stopPropagation()
                          onOpenMember(member)
                        }}
                      >
                        <span className={styles.displayName}>{member.display_name}</span>
                        {isSelf && <span className={styles.youTag}>(você)</span>}
                      </button>
                      {ownerBadge && (
                        <span className={styles.sub} title={ownerBadge.title}>
                          <span aria-hidden="true">{ownerBadge.label}</span>
                          <span className="sr-only">{ownerBadge.title}</span>
                        </span>
                      )}
                    </div>
                  </>
                }
                points={formatPoints(row.points)}
                exact={row.exact_hits}
              />,
            ]
          })}
        </tbody>
      </table>
    </div>
  )
}

export default function LeaderboardTab({
  groupId,
  currentUserId,
  tiebreakNote,
  competitionType = null,
  onOpenRules,
  compact = false,
  defaultExpanded = false,
  expectedRows,
  groupName,
  shareLink = null,
}: LeaderboardTabProps) {
  const { members, loading, error } = useGroupMembers(groupId)
  const { round, standings, loading: roundLoading } = useRoundStandings(groupId)
  const { partial, loading: partialLoading } = useLivePartial(groupId)
  const [selectedMember, setSelectedMember] = useState<Member | null>(null)
  const [shown, setShown] = useState<{ member: Member; key: number } | null>(null)
  const [expanded, setExpanded] = useState(defaultExpanded)
  const [viewKind, setViewKind] = useState<PeriodKind>('temporada')
  const [turnoChoice, setTurnoChoice] = useState<'turno-1' | 'turno-2' | null>(null)
  const [monthChoice, setMonthChoice] = useState<string | null>(null)
  const [bannerLabel, setBannerLabel] = useState('')

  const periodEnabled = viewKind !== 'temporada'
  const {
    data: periods,
    loading: periodLoading,
    error: periodError,
  } = usePeriodStandings(groupId, periodEnabled)

  const showTurno = competitionType === 'league'

  const activeTurno =
    viewKind === 'turno' && periods
      ? (turnoChoice ?? defaultTurnoId(periods.standings))
      : null
  const activeMonth =
    viewKind === 'mes' && periods
      ? (monthChoice && periods.months.includes(monthChoice) ? monthChoice : periods.months[0] ?? null)
      : null

  const live = partial.status === 'live'
  const displayRound = live ? partial.round : round
  const standingByUser = useMemo(
    () => new Map(standings.map((standing) => [standing.user_id, standing])),
    [standings],
  )
  const partialByUser = useMemo(
    () =>
      live
        ? new Map(partial.standings.map((standing) => [standing.user_id, standing]))
        : new Map<string, never>(),
    [live, partial],
  )
  const liveStandingsAsRound = useMemo((): RoundStanding[] => {
    if (!live) return []
    return partial.standings.map((standing) => ({
      user_id: standing.user_id,
      round_points: standing.round_points,
      position_change: null,
      streak: 0,
    }))
  }, [live, partial])
  const kings = useMemo(
    () => roundKings(live ? liveStandingsAsRound : standings),
    [live, liveStandingsAsRound, standings],
  )
  const showArrowsNote =
    !live && displayRound !== null && standings.some((s) => Boolean(s.position_change))
  const inPeriodView = activeTurno !== null || activeMonth !== null

  const highlightsOf = useCallback(
    (member: Member) =>
      memberHighlights({
        isOwner: member.role === 'owner',
        isKing: kings.has(member.user_id),
        streak: live ? 0 : (standingByUser.get(member.user_id)?.streak ?? 0),
        exactHits: member.exact_hits,
        unlikelyExact: live
          ? false
          : standingByUser.get(member.user_id)?.unlikely_exact === true,
      }),
    [kings, live, standingByUser],
  )

  const openMemberModal = useCallback((member: Member) => {
    trackEvent('click_leaderboard_ver_palpites')
    setSelectedMember(member)
    setShown((previous) => ({ member, key: (previous?.key ?? 0) + 1 }))
  }, [])

  const closeModal = useCallback(() => {
    setSelectedMember(null)
  }, [])

  const changeKind = useCallback((kind: PeriodKind) => {
    trackEvent('click_leaderboard_periodo', { period: kind })
    setViewKind(kind)
  }, [])

  const chooseTurno = useCallback((turnoId: 'turno-1' | 'turno-2') => {
    trackEvent('click_leaderboard_periodo', { period: turnoId })
    setTurnoChoice(turnoId)
  }, [])

  const chooseMonth = useCallback((monthId: string) => {
    trackEvent('click_leaderboard_periodo', { period: monthId })
    setMonthChoice(monthId)
  }, [])

  if (error) {
    return <ErrorState message={error} />
  }

  const sharePeriod = activeTurno ?? activeMonth
  const share =
    periodEnabled && periodLoading ? (
      <div className={`${styles.periodShare} ${styles.periodSharePlaceholder}`} aria-hidden="true">
        <Button variant="outline" size="sm" disabled tabIndex={-1}>
          Compartilhar ranking
        </Button>
      </div>
    ) : periods && sharePeriod && !periodError && !loading ? (
      <PeriodShare
        key={sharePeriod}
        groupName={groupName}
        period={sharePeriod}
        turno={periods.turno}
        standings={periods.standings[sharePeriod] ?? []}
        members={members}
        currentUserId={currentUserId}
        shareLink={shareLink}
      />
    ) : null

  const periodNav = (
    <PeriodNav
      share={share}
      competitionType={competitionType}
      showTurno={showTurno}
      viewKind={viewKind}
      periods={periods}
      activeTurno={activeTurno}
      activeMonth={activeMonth}
      loading={periodEnabled && periodLoading}
      turnoChoice={turnoChoice}
      onKind={changeKind}
      onTurno={chooseTurno}
      onMonth={chooseMonth}
    />
  )

  if (loading || roundLoading || partialLoading) {
    if (compact && expectedRows !== undefined) {
      const hasMore = expectedRows > COMPACT_ROWS
      const rows = hasMore && !expanded ? COMPACT_ROWS : expectedRows
      return (
        <>
          {periodNav}
          <CompactPlaceholder rows={rows} hasMore={hasMore} />
        </>
      )
    }
    return (
      <>
        {periodNav}
        <LeaderboardSkeleton groupId={groupId} expectedRows={expectedRows} />
      </>
    )
  }

  if (members.length === 0) {
    return (
      <>
        {periodNav}
        <div className={styles.empty}>
          <p>Nenhum membro encontrado.</p>
        </div>
      </>
    )
  }

  const orderedMembers = periodEnabled
    ? members
    : live
      ? [...members].sort((a, b) => {
          const aPos = partialByUser.get(a.user_id)?.season_position ?? Number.MAX_SAFE_INTEGER
          const bPos = partialByUser.get(b.user_id)?.season_position ?? Number.MAX_SAFE_INTEGER
          return aPos - bPos
        })
      : members
  const truncated = compact && !expanded && orderedMembers.length > COMPACT_ROWS
  const visibleMembers = truncated ? orderedMembers.slice(0, COMPACT_ROWS) : orderedMembers
  const updatedLabel = live && !periodEnabled ? formatPartialUpdatedAt(partial.updated_at) : ''
  if (updatedLabel && updatedLabel !== bannerLabel) setBannerLabel(updatedLabel)
  const periodPeriod = activeTurno ?? activeMonth
  const periodRows =
    inPeriodView && periods && periodPeriod ? periods.standings[periodPeriod] ?? [] : []
  const listedCount = periodEnabled && !periodLoading ? periodRows.length : members.length
  const placeholderRows =
    compact && !expanded ? Math.min(members.length, COMPACT_ROWS) : members.length

  const periodEmpty =
    viewKind === 'turno' && periods && periods.turno === null
      ? LEAGUE_WITHOUT_TURNO_TEXT
      : viewKind === 'mes' && periods && periods.months.length === 0
        ? NO_MONTHS_TEXT
        : null

  return (
    <>
      {periodNav}

      <Collapse open={live && !periodEnabled}>
        <p className={styles.partialBanner}>
          <span className="sr-only" role="status">
            Parcial provisória do ranking disponível.
          </span>
          Parcial provisória
          {bannerLabel ? ` · atualizada às ${bannerLabel}` : ''}
        </p>
      </Collapse>

      {periodEmpty && <p className={styles.periodEmpty}>{periodEmpty}</p>}
      {periodEnabled && periodError && <p className={styles.periodEmpty}>{PERIOD_ERROR_TEXT}</p>}
      {periodEnabled && periodLoading && (
        <>
          <p className="sr-only" role="status">
            Carregando recorte...
          </p>
          <PlaceholderTable rows={placeholderRows} round={null} />
        </>
      )}

      {inPeriodView && periods && periodPeriod && !periodEmpty && !periodError ? (
        <PeriodBody
          standings={periods.standings}
          period={periodPeriod}
          members={members}
          currentUserId={currentUserId}
          compact={compact}
          expanded={expanded}
          onOpenMember={openMemberModal}
        />
      ) : (
        !periodEnabled && (
          <div className={styles.root}>
            <table className={styles.table}>
              <RankingHead round={displayRound} provisional={live} />
              <tbody>
                {visibleMembers.map((member, index) => {
                  const isSelf = member.user_id === currentUserId
                  const highlights = highlightsOf(member)
                  const top = highlights[0]
                  const entry = partialByUser.get(member.user_id)
                  const roundStanding = live
                    ? (() => {
                        return entry
                          ? {
                              user_id: entry.user_id,
                              round_points: entry.round_points,
                              position_change: null,
                              streak: 0,
                            }
                          : undefined
                      })()
                    : standingByUser.get(member.user_id)
                  return (
                    <RankingRow
                      key={member.user_id}
                      className={isSelf ? styles.rowSelf : styles.row}
                      onClick={() => openMemberModal(member)}
                      title={`Ver palpites de ${member.display_name}`}
                      position={
                        <>
                          {index + 1}
                          {!live && (
                            <PositionChange
                              change={standingByUser.get(member.user_id)?.position_change}
                            />
                          )}
                        </>
                      }
                      identity={
                        <>
                          <Avatar
                            name={member.display_name}
                            src={member.avatar_url}
                            className={styles.avatar}
                          />
                          <div className={styles.nameBody}>
                            <button
                              type="button"
                              className={styles.nameLine}
                              aria-label={`Ver palpites de ${member.display_name}${isSelf ? ' (você)' : ''}`}
                              onClick={(event) => {
                                event.stopPropagation()
                                openMemberModal(member)
                              }}
                            >
                              <span className={styles.displayName}>{member.display_name}</span>
                              {isSelf && <span className={styles.youTag}>(você)</span>}
                            </button>
                            {top && (
                              <span className={styles.sub} title={top.title}>
                                <span aria-hidden="true">{top.label}</span>
                                <span className="sr-only">{top.title}</span>
                              </span>
                            )}
                          </div>
                        </>
                      }
                      round={
                        displayRound !== null ? <RoundPoints standing={roundStanding} /> : undefined
                      }
                      points={formatPoints(entry?.season_points ?? member.total_points)}
                      exact={entry?.season_exact ?? member.exact_hits}
                    />
                  )
                })}
              </tbody>
            </table>
          </div>
        )
      )}

      {compact && listedCount > COMPACT_ROWS && (
        <button
          type="button"
          className={styles.moreButton}
          aria-expanded={expanded}
          onClick={() => {
            trackEvent('click_leaderboard_ver_completo', { open: !expanded })
            setExpanded((open) => !open)
          }}
        >
          {expanded ? 'Ver só os primeiros' : 'Ver ranking completo'}
        </button>
      )}

      {(compact || tiebreakNote || onOpenRules || showArrowsNote || (live && !periodEnabled)) && (
        <p className={styles.rulesNote}>
          {tiebreakNote && <span>{tiebreakNote}</span>}
          {compact && !showArrowsNote && !live && <span aria-hidden="true">&nbsp;</span>}
          {live && !periodEnabled && (
            <span>Os pontos da rodada mudam enquanto os jogos estão ao vivo.</span>
          )}
          {showArrowsNote && !periodEnabled && (
            <span>{`As setas comparam com a posição antes da rodada ${displayRound}.`}</span>
          )}
          {onOpenRules && (
            <button
              type="button"
              className={styles.rulesLink}
              onClick={() => {
                trackEvent('click_leaderboard_como_pontua')
                onOpenRules()
              }}
            >
              Como pontua
            </button>
          )}
        </p>
      )}

      {shown && (
        <PredictionsModal
          key={shown.key}
          isOpen={selectedMember !== null}
          member={shown.member}
          groupId={groupId}
          onClose={closeModal}
          onOpenChangeComplete={(open) => {
            if (!open) {
              setShown((current) => (current?.key === shown.key ? null : current))
            }
          }}
          streak={live ? 0 : standingByUser.get(shown.member.user_id)?.streak}
          referenceRound={displayRound}
          highlights={highlightsOf(shown.member).map((highlight) => highlight.label)}
        />
      )}
    </>
  )
}
