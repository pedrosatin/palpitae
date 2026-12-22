import { trackEvent } from '../../../analytics/ga'
import Collapse from '../../Collapse'
import { ChevronRightIcon } from '../../Icons/Icons'
import shared from '../../modal-shared.module.css'
import styles from '../CreateGroupModal.module.css'
import { MAX_POINTS, PRESET_LABELS } from '../constants'
import type { CreateGroupForm } from '../hooks/useCreateGroupForm'
import DoubleMatchField from './DoubleMatchField'
import ScoringRulesField from './ScoringRulesField'
import VisibilityField from './VisibilityField'

const RULES_BODY_ID = 'group-rules'

function rulesSummary(form: CreateGroupForm): string {
  const parts = [
    `${PRESET_LABELS[form.scoringPreset]} (${form.pointsExact}/${form.pointsWinner} pts)`,
  ]
  if (form.showPenaltyField && form.pointsClassified > 0) {
    parts.push(`Classificado +${form.pointsClassified}`)
  }
  parts.push(form.predictionsVisibility === 'hidden' ? 'Oculto até o jogo' : 'Sempre visível')
  parts.push(form.doubleMatchEnabled ? 'Dobro ligado' : 'Dobro desligado')
  return parts.join(' · ')
}

export default function GroupRulesSection({ form }: { form: CreateGroupForm }) {
  const { rulesOpen, setRulesOpen, rulesError, showPenaltyField } = form

  function toggle() {
    trackEvent('click_create_group_regras', { open: !rulesOpen })
    setRulesOpen(!rulesOpen)
  }

  return (
    <div>
      <button
        type="button"
        className={styles.rulesToggle}
        aria-expanded={rulesOpen}
        aria-controls={rulesOpen ? RULES_BODY_ID : undefined}
        onClick={toggle}
      >
        <span className={styles.rulesText}>
          <span className={styles.rulesTitle}>Regras do grupo</span>
          <span className={styles.rulesSummary}>{rulesSummary(form)}</span>
        </span>
        <span className={styles.rulesChevron} data-open={rulesOpen || undefined}>
          <ChevronRightIcon />
        </span>
      </button>
      <Collapse id={RULES_BODY_ID} open={rulesOpen} innerClassName={styles.rulesBody}>
        {rulesError && (
          <p className={shared.error} role="alert">
            {rulesError}
          </p>
        )}
        <ScoringRulesField
          scoringPreset={form.scoringPreset}
          setScoringPreset={form.setScoringPreset}
          pointsExact={form.pointsExact}
          setPointsExact={form.setPointsExact}
          pointsWinner={form.pointsWinner}
          setPointsWinner={form.setPointsWinner}
          pointsPenalty={form.pointsPenalty}
          setPointsPenalty={form.setPointsPenalty}
          showPenaltyField={showPenaltyField}
        />

        {showPenaltyField && (
          <div className={shared.field}>
            <label className={shared.label} htmlFor="points-classified">
              Bônus classificado
            </label>
            <input
              id="points-classified"
              className={shared.input}
              type="number"
              min={0}
              max={MAX_POINTS}
              step={1}
              value={form.pointsClassified}
              onChange={(e) => form.setPointsClassified(Number(e.target.value))}
            />
            <p>
              Por acertar quem avança no jogo decisivo. Em ida e volta, considera seus dois
              palpites. 0 desliga.
            </p>
          </div>
        )}

        <VisibilityField
          predictionsVisibility={form.predictionsVisibility}
          setPredictionsVisibility={form.setPredictionsVisibility}
        />

        <DoubleMatchField
          doubleMatchEnabled={form.doubleMatchEnabled}
          setDoubleMatchEnabled={form.setDoubleMatchEnabled}
        />
      </Collapse>
    </div>
  )
}
