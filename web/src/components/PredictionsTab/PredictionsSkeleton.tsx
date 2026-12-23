import Button from '../Button'
import Select from '../Select'
import MatchCardSkeleton from '../MatchCard/MatchCardSkeleton'
import RoundNavSkeleton from '../RoundHeader/RoundNavSkeleton'
import { SkeletonRegion, SkeletonText } from '../Skeleton'
import styles from './PredictionsTab.module.css'
import { IMPORT_BAR, useImportBarShape } from './importBarShape'

const TEAM_WIDTHS: [string, string][] = [
  ['9ch', '9ch'],
  ['8ch', '10ch'],
  ['7ch', '11ch'],
  ['10ch', '8ch'],
  ['11ch', '7ch'],
  ['8ch', '9ch'],
  ['9ch', '7ch'],
  ['7ch', '8ch'],
  ['10ch', '9ch'],
  ['8ch', '8ch'],
]

function ImportBarSkeleton({ shape }: { shape: number }) {
  if (shape === IMPORT_BAR.selector) {
    return (
      <div className={styles.importBar}>
        <span className={styles.importLabel}>
          <SkeletonText text="Importar palpites de:" />
        </span>
        <Select className={styles.importSelect} disabled tabIndex={-1} />
        <Button size="sm" className={styles.importBtn} disabled tabIndex={-1}>
          <SkeletonText text="Importar" />
        </Button>
      </div>
    )
  }
  if (shape === IMPORT_BAR.info) {
    return (
      <div className={`${styles.importBar} ${styles.importBarInfo}`}>
        <span className={styles.importInfo}>
          <SkeletonText text="Você já importou palpites de outro grupo." />
        </span>
        <button type="button" className={styles.importInfoLink} disabled tabIndex={-1}>
          <SkeletonText text="Importar de novo" />
        </button>
      </div>
    )
  }
  return (
    <div className={styles.importBar}>
      <button type="button" className={styles.postponedHintLink} disabled tabIndex={-1}>
        <SkeletonText text="Importar de outro grupo" />
      </button>
    </div>
  )
}

export default function PredictionsSkeleton({
  groupId,
  userId,
  label = 'Carregando jogos...',
}: {
  groupId: string
  userId: string | undefined
  label?: string
}) {
  const importBar = useImportBarShape(groupId, userId)
  return (
    <SkeletonRegion scope={`palpitar:${groupId}`} label={label} className={styles.root}>
      {importBar !== IMPORT_BAR.none && <ImportBarSkeleton shape={importBar} />}
      <div className={styles.roundHeading}>
        <RoundNavSkeleton className={styles.roundBar} />
        <p className={styles.roundProgress}>
          <span className={styles.progressPending}>
            <SkeletonText width="8ch" />
          </span>
          <span aria-hidden="true" />
          <span>
            <SkeletonText width="24ch" />
          </span>
        </p>
      </div>
      <div className={styles.rounds}>
        <div className={styles.matchGroup}>
          <div className={styles.day}>
            <h3 className={styles.dayHeader}>
              <SkeletonText width="15ch" />
            </h3>
            <div className={styles.dayBlock}>
              {TEAM_WIDTHS.map(([home, away], index) => (
                <MatchCardSkeleton key={index} homeWidth={home} awayWidth={away} />
              ))}
            </div>
          </div>
        </div>
      </div>
    </SkeletonRegion>
  )
}
