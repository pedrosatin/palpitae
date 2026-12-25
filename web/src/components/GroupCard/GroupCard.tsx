import { formatPoints } from '../../lib/formatPoints'
import { useId, useState } from 'react'
import { Link } from 'react-router-dom'
import Button from '../Button'
import ShareGroupModal from '../ShareGroupModal'
import GroupRowBody from './GroupRowBody'
import { trackEvent } from '../../analytics/ga'
import {
  groupRoundStatus,
  groupRoundStatusLabel,
  groupRoundStatusVisualParts,
  type DeadlineMatch,
  type RoundAgreement,
} from '../../lib/dashboardStatus'
import { hasPosition } from '../../lib/groupPosition'
import styles from './GroupCard.module.css'

export interface PodiumEntry {
  position: number
  display: string
  points: number
  is_you: boolean
}

export interface GroupWithStats {
  id: string
  name: string
  is_admin: boolean
  competition_id: string
  competition_name: string | null
  competition_type?: 'league' | 'cup' | null
  competition_status?: 'upcoming' | 'ongoing' | 'finished' | null
  points_exact?: number
  created_at: string
  member_count: number
  user_position: number | null
  user_points: number
  pending_predictions: number
  next_deadline?: DeadlineMatch | null
  next_match_at?: string | null
  current_round_label?: string | null
  current_round_agreement?: RoundAgreement | null
  round_ends_at?: string | null
  live_matches?: number
  podium?: PodiumEntry[] | null
  preseason_pending?: boolean
}

interface GroupCardProps {
  group: GroupWithStats
  nowMs: number
  onClick: () => void
}

function finishedSummaryParts(group: GroupWithStats): string[] {
  const champion = group.podium?.find((entry) => entry.position === 1)
  return [
    'Encerrado',
    champion &&
      `campeão: ${champion.is_you ? 'você' : champion.display}, ${formatPoints(champion.points)} pts`,
    group.user_position != null && `você ficou em ${group.user_position}º`,
  ].filter((part): part is string => Boolean(part))
}

function groupSummaryParts(group: GroupWithStats): string[] {
  const members = group.member_count === 1 ? '1 membro' : `${group.member_count} membros`
  const standing =
    group.user_position != null
      ? `${group.user_position}º${group.member_count == null ? '' : ` de ${group.member_count}`}`
      : group.member_count == null
        ? null
        : members
  return [
    group.competition_name,
    standing,
    group.user_points == null ? null : `${formatPoints(group.user_points)} pts`,
  ].filter((part): part is string => Boolean(part))
}

export default function GroupCard({ group, nowMs, onClick }: GroupCardProps) {
  const descriptionId = useId()
  const statusId = useId()
  const [shareOpen, setShareOpen] = useState(false)
  const finished = group.competition_status === 'finished'
  const status = finished ? null : groupRoundStatus(group)
  const canShare =
    finished &&
    group.user_position != null &&
    hasPosition(group) &&
    group.member_count != null &&
    group.user_points != null
  const pending = status?.kind === 'pending'
  const summaryParts = finished ? finishedSummaryParts(group) : groupSummaryParts(group)
  const summaryTitle = summaryParts.join(', ')

  return (
    <li className={styles.row}>
      <Link
        className={styles.groupLink}
        to={`/grupos/${group.id}`}
        aria-label={`Abrir grupo ${group.name}`}
        aria-describedby={status ? `${descriptionId} ${statusId}` : descriptionId}
        onClick={(event) => {
          if (
            !event.ctrlKey &&
            !event.metaKey &&
            !event.shiftKey &&
            !event.altKey &&
            event.button === 0
          ) {
            onClick()
          }
        }}
      >
        <GroupRowBody
          aside={
            pending && (
              <span id={statusId} className={styles.pending}>
                {status.count === 1 ? 'falta 1' : `faltam ${status.count}`}
              </span>
            )
          }
        >
          <h3 className={styles.name} title={group.name}>
            {group.name}
          </h3>
          <StatusLine id={descriptionId} parts={summaryParts} label={summaryTitle} title={summaryTitle} />
          {status && !pending && (
            <StatusLine
              id={statusId}
              parts={groupRoundStatusVisualParts(status, nowMs)}
              label={groupRoundStatusLabel(status, nowMs)}
            />
          )}
        </GroupRowBody>
      </Link>

      {canShare && (
        <>
          <Button
            variant="ghost"
            className={styles.shareButton}
            onClick={() => {
              trackEvent('click_groupcard_compartilhar')
              setShareOpen(true)
            }}
          >
            Compartilhar resultado
          </Button>
          <ShareGroupModal isOpen={shareOpen} onClose={() => setShareOpen(false)} group={group} />
        </>
      )}
    </li>
  )
}

function StatusLine({
  id,
  parts,
  label,
  title,
}: {
  id: string
  parts: string[]
  label: string
  title?: string
}) {
  if (parts.length === 1 && parts[0] === label) {
    return (
      <p id={id} className={styles.summary} title={title}>
        {label}
      </p>
    )
  }
  return (
    <p id={id} className={styles.summary} title={title}>
      <span className={styles.summaryParts} aria-hidden="true">
        {parts.map((part) => (
          <span key={part}>{part}</span>
        ))}
      </span>
      <span className="sr-only">{label}</span>
    </p>
  )
}
