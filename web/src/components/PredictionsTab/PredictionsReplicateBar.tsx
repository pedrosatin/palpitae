import type { usePredictionsTab } from './usePredictionsTab'
import styles from './SaveBar.module.css'

type ReplicateProps = Pick<
  ReturnType<typeof usePredictionsTab>,
  'replicateTargets' | 'replicateOverflow' | 'replicateEnabled' | 'handleReplicateToggle'
>

/**
 * Opção "Aplicar também em" acima do botão de salvar, com os nomes dos grupos onde
 * o palpite também será gravado.
 */
export default function PredictionsReplicateBar({
  replicateTargets,
  replicateOverflow,
  replicateEnabled,
  handleReplicateToggle,
}: ReplicateProps) {
  if (replicateTargets.length === 0) return null
  const label = `Aplicar também em: ${replicateTargets.map((g) => g.name).join(', ')}`
  return (
    <div className={styles.replicate}>
      <label className={styles.replicateOption} title={label}>
        <input
          type="checkbox"
          className={styles.replicateCheckbox}
          checked={replicateEnabled}
          onChange={(e) => handleReplicateToggle(e.target.checked)}
        />
        <span className={styles.replicateNames}>{label}</span>
      </label>
      {replicateOverflow > 0 && (
        <span className={styles.info}>
          O limite é de {replicateTargets.length} grupos por vez.{' '}
          {replicateOverflow === 1
            ? '1 grupo fica de fora.'
            : `${replicateOverflow} grupos ficam de fora.`}
        </span>
      )}
    </div>
  )
}
