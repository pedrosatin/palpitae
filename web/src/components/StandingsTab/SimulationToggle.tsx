import { trackEvent } from '../../analytics/ga'
import styles from './StandingsTab.module.css'

const TABLE_MODES = [
  { mode: 'atual', label: 'Atual' },
  { mode: 'meus_palpites', label: 'Meus palpites' },
  { mode: 'simular', label: 'Simular' },
] as const
export type TableMode = (typeof TABLE_MODES)[number]['mode']

export function SimulationToggle({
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
