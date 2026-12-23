import type { PeriodKind } from '../../lib/periodStandings'
import styles from './LeaderboardTab.module.css'

export default function PeriodToggle({
  showTurno,
  viewKind,
  onKind,
}: {
  showTurno: boolean
  viewKind: PeriodKind
  onKind: (kind: PeriodKind) => void
}) {
  const kinds: { kind: PeriodKind; label: string }[] = [
    { kind: 'temporada', label: 'Temporada' },
    { kind: 'mes', label: 'Mês' },
  ]
  if (showTurno) kinds.splice(1, 0, { kind: 'turno', label: 'Turno' })

  return (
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
  )
}
