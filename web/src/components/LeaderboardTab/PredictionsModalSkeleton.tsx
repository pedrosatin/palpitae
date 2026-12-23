import { useMemo } from 'react'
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
        groups: new Set(shown.map((p) => p.group_name).filter(Boolean)).size,
        unpicked: shown.filter((p) => p.predicted_home_score === null).length,
        firstUnpicked: first?.predicted_home_score === null,
        finished: first?.match_status === 'finished',
        classified: Boolean(first?.predicted_classified),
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

function PickSkeleton({ shape }: { shape: VisitShape }) {
  return (
    <>
      <div className={styles.predScores}>
        <ScorePair label="Palpite" />
        {shape.finished === true && <ScorePair label="Resultado" />}
      </div>
      {shape.classified === true && (
        <p className={styles.predNone}>
          <SkeletonText text="Classificado previsto: TIM" />
        </p>
      )}
      <div className={styles.predMeta}>
        <span className={styles.predDate}>
          <SkeletonText text="00/00, 00:00" />
        </span>
        {shape.finished === true && (
          <span className={styles.predPointsZero}>
            <SkeletonText text="0 pts" />
          </span>
        )}
      </div>
    </>
  )
}

function ItemSkeleton({ picked, shape }: { picked: boolean; shape: VisitShape }) {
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
      {picked ? (
        <PickSkeleton shape={shape} />
      ) : (
        <p className={styles.predNone}>
          <SkeletonText text="00/00, 00:00" />
        </p>
      )}
    </PredictionItemShell>
  )
}

function pickedRows(shape: VisitShape, matches: number) {
  const unpicked = typeof shape.unpicked === 'number' ? Math.min(shape.unpicked, matches) : 0
  return Array.from({ length: matches }, (_, index) =>
    shape.firstUnpicked === true ? index >= unpicked : index < matches - unpicked,
  )
}

export default function PredictionsModalSkeleton({ groupId }: { groupId: string }) {
  const scope = memberPredictionsScope(groupId)
  const shape = useMemo(() => readVisitShape(scope), [scope])
  const matches = skeletonCount(shape.matches, SKELETON_MATCHES, MAX_SKELETON_MATCHES)
  const groups = skeletonCount(shape.groups, 1, matches)
  const named = typeof shape.groups === 'number' && shape.groups > 0
  const rows = pickedRows(shape, matches)
  const perGroup = Math.ceil(matches / groups)
  return (
    <SkeletonRegion scope={scope} label="Carregando palpites...">
      <RoundNavSkeleton className={styles.modalRoundNav} />
      <div className={styles.predGroups}>
        {Array.from({ length: Math.ceil(matches / perGroup) }, (_, group) => (
          <div key={group} className={styles.predGroup}>
            {named && (
              <h4 className={styles.predGroupHeader}>
                <SkeletonText width="8ch" />
              </h4>
            )}
            <ul className={styles.predList}>
              {rows.slice(group * perGroup, (group + 1) * perGroup).map((picked, index) => (
                <ItemSkeleton key={index} picked={picked} shape={shape} />
              ))}
            </ul>
          </div>
        ))}
      </div>
    </SkeletonRegion>
  )
}
