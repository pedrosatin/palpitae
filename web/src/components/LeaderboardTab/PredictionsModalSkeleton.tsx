import { useMemo } from 'react'
import { groupConsecutiveBy } from '../../lib/groupConsecutiveBy'
import { readVisitShape, type VisitShape } from '../../lib/visitShape'
import RoundNavSkeleton from '../RoundHeader/RoundNavSkeleton'
import {
  RememberShape,
  SkeletonBlock,
  SkeletonRegion,
  SkeletonText,
  skeletonCount,
} from '../Skeleton'
import crest from '../TeamCrest/TeamCrest.module.css'
import { PredictionItemShell } from './components/PredictionItemShell'
import styles from './LeaderboardTab.module.css'
import type { UserPrediction } from './types'

const SKELETON_MATCHES = 10
const MAX_SKELETON_MATCHES = 16

function memberPredictionsScope(groupId: string) {
  return `palpites-membro:${groupId}`
}

function shownByDefault(predictions: UserPrediction[], defaultRound: string | null) {
  const round = predictions.some((p) => p.round === defaultRound)
    ? defaultRound
    : predictions.at(-1)?.round
  return predictions.filter((p) => p.round === round)
}

function hasClassified(p: UserPrediction) {
  return p.predicted_home_score !== null && Boolean(p.predicted_classified)
}

export function RememberPredictionsShape({
  groupId,
  predictions,
  defaultRound,
}: {
  groupId: string
  predictions: UserPrediction[]
  defaultRound: string | null
}) {
  const shown = shownByDefault(predictions, defaultRound)
  const first = shown[0]
  return (
    <RememberShape
      scope={memberPredictionsScope(groupId)}
      shape={{
        matches: shown.length,
        groups: groupConsecutiveBy(shown, (p) => p.group_name).filter(([name]) => name).length,
        unpicked: shown.filter((p) => p.predicted_home_score === null).length,
        firstUnpicked: first?.predicted_home_score === null,
        finished: first?.match_status === 'finished',
        classified: shown.filter(hasClassified).length,
        firstClassified: first !== undefined && hasClassified(first),
      }}
    />
  )
}

function TeamCrestSkeleton() {
  return <SkeletonBlock className={`${crest.fallback} ${crest.sm}`} />
}

function ScorePair({ label }: { label: string }) {
  return (
    <span className={styles.predPair}>
      <span className={styles.predLabel}>
        <SkeletonText text={label} />
      </span>
      <span className={styles.predScore}>
        <SkeletonText text="0 × 0" />
      </span>
    </span>
  )
}

function PickSkeleton({ finished, classified }: { finished: boolean; classified: boolean }) {
  return (
    <>
      <div className={styles.predScores}>
        <ScorePair label="Palpite" />
        {finished && <ScorePair label="Resultado" />}
      </div>
      {classified && (
        <p className={styles.predNone}>
          <SkeletonText text="Classificado previsto: TIM" />
        </p>
      )}
      <div className={styles.predMeta}>
        <span className={styles.predDate}>
          <SkeletonText text="00/00, 00:00" />
        </span>
        {finished && (
          <span className={styles.predPointsZero}>
            <SkeletonText text="0 pts" />
          </span>
        )}
      </div>
    </>
  )
}

type Row = { picked: boolean; classified: boolean }

function ItemSkeleton({ row, finished }: { row: Row; finished: boolean }) {
  return (
    <PredictionItemShell
      home={
        <>
          <TeamCrestSkeleton />
          <SkeletonText width="3ch" />
        </>
      }
      away={
        <>
          <SkeletonText width="3ch" />
          <TeamCrestSkeleton />
        </>
      }
    >
      {row.picked ? (
        <PickSkeleton finished={finished} classified={row.classified} />
      ) : (
        <p className={styles.predNone}>
          <SkeletonText text="00/00, 00:00" />
        </p>
      )}
    </PredictionItemShell>
  )
}

function marked(total: number, count: number | boolean | undefined, fromStart: boolean) {
  const amount = typeof count === 'number' ? Math.min(count, total) : 0
  return Array.from({ length: total }, (_, index) =>
    fromStart ? index < amount : index >= total - amount,
  )
}

function rowsFrom(shape: VisitShape, matches: number): Row[] {
  const unpicked = marked(matches, shape.unpicked, shape.firstUnpicked === true)
  const picks = unpicked.filter((missing) => !missing).length
  const classified = marked(picks, shape.classified, shape.firstClassified === true)
  let pick = 0
  return unpicked.map((missing) =>
    missing ? { picked: false, classified: false } : { picked: true, classified: classified[pick++] },
  )
}

function splitEvenly(rows: Row[], groups: number): Row[][] {
  const size = Math.floor(rows.length / groups)
  const extra = rows.length % groups
  return Array.from({ length: groups }, (_, group) => {
    const start = group * size + Math.min(group, extra)
    return rows.slice(start, start + size + (group < extra ? 1 : 0))
  })
}

export default function PredictionsModalSkeleton({ groupId }: { groupId: string }) {
  const scope = memberPredictionsScope(groupId)
  const shape = useMemo(() => readVisitShape(scope), [scope])
  const matches = skeletonCount(shape.matches, SKELETON_MATCHES, MAX_SKELETON_MATCHES)
  const groups = skeletonCount(shape.groups, 1, matches)
  const named = typeof shape.groups === 'number' && shape.groups > 0
  return (
    <SkeletonRegion scope={scope} label="Carregando palpites...">
      <RoundNavSkeleton className={styles.modalRoundNav} />
      <div className={styles.predGroups}>
        {splitEvenly(rowsFrom(shape, matches), groups).map((rows, group) => (
          <div key={group} className={styles.predGroup}>
            {named && (
              <h4 className={styles.predGroupHeader}>
                <SkeletonText width="8ch" />
              </h4>
            )}
            <ul className={styles.predList}>
              {rows.map((row, index) => (
                <ItemSkeleton key={index} row={row} finished={shape.finished === true} />
              ))}
            </ul>
          </div>
        ))}
      </div>
    </SkeletonRegion>
  )
}
