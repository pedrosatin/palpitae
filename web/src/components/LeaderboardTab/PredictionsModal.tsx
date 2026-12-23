import { trackEvent } from '../../analytics/ga'
import { useRoundNav } from '../../hooks/useRoundNav'
import { groupConsecutiveBy } from '../../lib/groupConsecutiveBy'
import { STREAK_BADGE_MIN, streakLabel, STREAK_HELP } from '../../lib/roundSummary'
import Modal from '../Modal'
import RoundHeader from '../RoundHeader/RoundHeader'
import shared from '../tab-shared.module.css'
import styles from './LeaderboardTab.module.css'
import type { Member, UserPrediction } from './types'
import { useMemberPredictions } from './hooks/useMemberPredictions'
import { PredictionItem } from './components/PredictionItem'
import PredictionsModalSkeleton, { RememberPredictionsShape } from './PredictionsModalSkeleton'

interface PredictionsModalProps {
  isOpen?: boolean
  member: Member
  groupId: string
  streak?: number
  referenceRound?: string | null
  highlights?: string[]
  onClose: () => void
  onOpenChangeComplete?: (open: boolean) => void
}

export function groupedByGroupName(ms: UserPrediction[]): [string | null, UserPrediction[]][] {
  return groupConsecutiveBy(ms, (m) => m.group_name ?? null)
}

export default function PredictionsModal({
  isOpen = true,
  member,
  groupId,
  onClose,
  onOpenChangeComplete,
  streak,
  referenceRound,
  highlights = [],
}: PredictionsModalProps) {
  const {
    modalPredictions,
    modalDefaultRound,
    modalLoading,
    modalError,
    modalRoundIndex,
    setModalRoundIndex,
  } = useMemberPredictions(groupId, member.user_id)

  const modalByRound = new Map<string, UserPrediction[]>()
  for (const p of modalPredictions) {
    if (!modalByRound.has(p.round)) modalByRound.set(p.round, [])
    modalByRound.get(p.round)!.push(p)
  }
  const knockoutRounds = new Set(modalPredictions.filter((p) => p.is_knockout).map((p) => p.round))
  const modalRoundKeys = Array.from(modalByRound.keys())
  const safeModalIndex = Math.min(modalRoundIndex, Math.max(0, modalRoundKeys.length - 1))
  const selectedModalRound = modalRoundKeys[safeModalIndex]

  const labelFor = (r: string) => modalByRound.get(r)?.[0]?.round_label ?? r
  const { prev, next } = useRoundNav(modalRoundKeys, safeModalIndex, setModalRoundIndex, {
    prev: 'click_leaderboard_rodada_anterior',
    next: 'click_leaderboard_proxima_rodada',
  })

  const title = `Palpites de ${member.display_name}`

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      onOpenChangeComplete={onOpenChangeComplete}
      title={
        <span className={styles.modalTitle} title={title}>
          {title}
        </span>
      }
      analyticsId="palpites_membro"
    >
      {highlights.length > 0 && <p className={styles.modalHighlights}>{highlights.join(' · ')}</p>}
      {referenceRound && streak !== undefined && streak >= STREAK_BADGE_MIN && (
        <p className={styles.modalStreak} title={STREAK_HELP}>
          {streakLabel(streak)} (até a rodada {referenceRound}).
        </p>
      )}
      {modalLoading && <PredictionsModalSkeleton groupId={groupId} />}
      {modalError && <p className={styles.modalError}>{modalError}</p>}
      {!modalLoading && !modalError && modalPredictions.length === 0 && (
        <p className={styles.modalEmpty}>Nenhum jogo encontrado.</p>
      )}
      {!modalLoading && !modalError && modalPredictions.length > 0 && (
        <>
          <RememberPredictionsShape
            groupId={groupId}
            predictions={modalPredictions}
            defaultRound={modalDefaultRound}
          />
          <RoundHeader
            id="leaderboard-round-select"
            className={`${styles.modalRoundNav} ${shared.compactNav}`}
            roundKeys={modalRoundKeys}
            safeIndex={safeModalIndex}
            selectedRound={selectedModalRound}
            labelFor={labelFor}
            knockoutRounds={knockoutRounds}
            onPrev={prev}
            onNext={next}
            onSelect={(round) => {
              trackEvent('change_leaderboard_rodada', { round })
              setModalRoundIndex(modalRoundKeys.indexOf(round))
            }}
          />
          <div className={styles.predGroups}>
            {groupedByGroupName(modalByRound.get(selectedModalRound) ?? []).map(
              ([groupName, matches]) => (
                <div key={groupName ?? '__no_group'} className={styles.predGroup}>
                  {groupName && <h4 className={styles.predGroupHeader}>Grupo {groupName}</h4>}
                  <ul className={styles.predList}>
                    {matches.map((p) => (
                      <PredictionItem key={p.match_id} prediction={p} />
                    ))}
                  </ul>
                </div>
              ),
            )}
          </div>
        </>
      )}
    </Modal>
  )
}
