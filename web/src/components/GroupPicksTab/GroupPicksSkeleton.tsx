import { useMemo } from 'react'
import type { RoundReminder } from '../../lib/groupReminder'
import { readVisitShape } from '../../lib/visitShape'
import RoundNavSkeleton from '../RoundHeader/RoundNavSkeleton'
import share from '../ShareButtons/ShareButtons.module.css'
import {
  RememberShape,
  SkeletonBlock,
  SkeletonRegion,
  SkeletonText,
  skeletonCount,
} from '../Skeleton'
import crest from '../TeamCrest/TeamCrest.module.css'
import styles from './GroupPicksTab.module.css'
import { PickRowShell, PicksCardShell } from './PicksCardShell'

const SKELETON_MATCHES = 4
const MAX_SKELETON_MATCHES = 5

function groupPicksScope(groupId: string) {
  return `palpites-grupo:${groupId}`
}

export function RememberPicksShape({
  groupId,
  matches,
  reminder,
  selfUserId,
  notice,
}: {
  groupId: string
  matches: number
  reminder: RoundReminder | null
  selfUserId: string
  notice: boolean
}) {
  const missing = reminder?.missing ?? []
  return (
    <RememberShape
      scope={groupPicksScope(groupId)}
      shape={{
        matches,
        reminder: reminder !== null,
        missing: missing.length > 0,
        button: Boolean(reminder?.deadline) && missing.some((m) => m.user_id !== selfUserId),
        notice,
      }}
    />
  )
}

function TeamSkeleton({ crestFirst }: { crestFirst: boolean }) {
  const badge = <SkeletonBlock className={`${crest.fallback} ${crest.sm}`} />
  return (
    <>
      {crestFirst && badge}
      <SkeletonText width="3ch" />
      {!crestFirst && badge}
    </>
  )
}

function SummarySkeleton({ shape }: { shape: ReturnType<typeof readVisitShape> }) {
  if (shape.reminder !== true && shape.notice !== true) return null
  return (
    <section className={styles.roundSummary}>
      {shape.reminder === true &&
        (shape.missing === true ? (
          <div className={styles.reminderRow}>
            <p className={styles.summaryText}>
              <SkeletonText text="Faltam palpitar: 2 pessoas e você" />
            </p>
            {shape.button === true && (
              <SkeletonBlock className={`${share.shareBtn} ${share.tallBtn}`}>
                <span className={share.icon} />
                <SkeletonText text="Lembrar no WhatsApp" />
              </SkeletonBlock>
            )}
          </div>
        ) : (
          <p className={styles.summaryText}>
            <SkeletonText text="Todo mundo palpitou ✓" />
          </p>
        ))}
      {shape.notice === true && (
        <p className={styles.hidden}>
          <SkeletonText text="Os palpites dos outros membros aparecem quando o jogo começar." />
        </p>
      )}
    </section>
  )
}

export default function GroupPicksSkeleton({
  groupId,
  label = 'Carregando palpites do grupo...',
  showRoundNav = true,
}: {
  groupId: string
  label?: string
  showRoundNav?: boolean
}) {
  const shape = useMemo(() => readVisitShape(groupPicksScope(groupId)), [groupId])
  const matches = skeletonCount(shape.matches, SKELETON_MATCHES, MAX_SKELETON_MATCHES)
  return (
    <SkeletonRegion scope={groupPicksScope(groupId)} label={label}>
      <div className={styles.root}>
        {showRoundNav && <RoundNavSkeleton />}
        <SummarySkeleton shape={shape} />
        <div className={styles.matchList}>
          <div className={styles.day}>
            <h3 className={styles.dayHeader}>
              <SkeletonText width="15ch" />
            </h3>
            <div className={styles.dayBlock}>
              {Array.from({ length: matches }, (_, index) => (
                <PicksCardShell
                  key={index}
                  home={<TeamSkeleton crestFirst />}
                  middle={<span className={styles.vs}>×</span>}
                  away={<TeamSkeleton crestFirst={false} />}
                >
                  <p className={styles.matchTime}>
                    <SkeletonText text="00:00" />
                  </p>
                  <p className={styles.pickersCount}>
                    <SkeletonText text="0 de 0 palpitaram" />
                  </p>
                  <ul className={styles.pickList}>
                    <PickRowShell self={false}>
                      <span className={styles.pickName}>
                        <SkeletonText width="10ch" />
                      </span>
                      <SkeletonText text="0 × 0" />
                    </PickRowShell>
                  </ul>
                </PicksCardShell>
              ))}
            </div>
          </div>
        </div>
      </div>
    </SkeletonRegion>
  )
}
