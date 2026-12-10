import { trackEvent } from '../../../analytics/ga'
import shared from '../../modal-shared.module.css'
import styles from '../CreateGroupModal.module.css'

interface DoubleMatchFieldProps {
  doubleMatchEnabled: boolean
  setDoubleMatchEnabled: (enabled: boolean) => void
}

export default function DoubleMatchField({
  doubleMatchEnabled,
  setDoubleMatchEnabled,
}: DoubleMatchFieldProps) {
  function handleToggle(enabled: boolean) {
    trackEvent('click_create_group_jogo_em_dobro', { enabled })
    setDoubleMatchEnabled(enabled)
  }

  return (
    <div className={shared.field}>
      <span className={shared.label} id="double-match-label">
        Jogo em dobro
      </span>
      <label htmlFor="double-match-enabled" className={styles.doubleMatchLabel}>
        <input
          id="double-match-enabled"
          type="checkbox"
          checked={doubleMatchEnabled}
          onChange={(e) => handleToggle(e.target.checked)}
        />
        <span>
          Cada pessoa escolhe um jogo da rodada que vale o dobro dos pontos. Desligue se o grupo
          preferir pontuação simples.
        </span>
      </label>
    </div>
  )
}
