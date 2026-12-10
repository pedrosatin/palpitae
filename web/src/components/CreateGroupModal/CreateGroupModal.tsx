import Button from '../Button'
import Collapse from '../Collapse'
import Modal from '../Modal'
import Select from '../Select'
import styles from './CreateGroupModal.module.css'
import shared from '../modal-shared.module.css'
import CreateGroupSuccessView from './components/CreateGroupSuccessView'
import DoubleMatchField from './components/DoubleMatchField'
import ScoringRulesField from './components/ScoringRulesField'
import VisibilityField from './components/VisibilityField'
import { useCreateGroupForm } from './hooks/useCreateGroupForm'
import {
  COMPETITION_TESTING_NOTICE_TEXT,
  showsCompetitionTestingNotice,
} from '../../lib/competitionTestingNotice'
import type { Competition, CreatedGroup } from './types'
import StableLabel from '../StableLabel'

interface CreateGroupModalProps {
  isOpen: boolean
  onClose: () => void
  onCreated: (group: CreatedGroup) => void
  preferredCompetitionSlug?: string
}

const UNAVAILABLE_HINT_ID = 'group-competition-unavailable'
const ONGOING_HINT_ID = 'group-competition-ongoing'
const TESTING_HINT_ID = 'group-competition-testing'

export default function CreateGroupModal({
  isOpen,
  onClose,
  onCreated,
  preferredCompetitionSlug,
}: CreateGroupModalProps) {
  const {
    competitions,
    competitionGroups,
    loadingCompetitions,
    name,
    setName,
    competitionId,
    setCompetitionId,
    preferredCompetitionUnavailable,
    scoringPreset,
    setScoringPreset,
    pointsExact,
    setPointsExact,
    pointsWinner,
    setPointsWinner,
    pointsClassified,
    setPointsClassified,
    pointsPenalty,
    setPointsPenalty,
    predictionsVisibility,
    setPredictionsVisibility,
    doubleMatchEnabled,
    setDoubleMatchEnabled,
    submitting,
    error,
    created,
    showPenaltyField,
    handleClose,
    handleSubmit,
  } = useCreateGroupForm({ isOpen, onClose, onCreated, preferredCompetitionSlug })

  const { ongoing, upcoming } = competitionGroups
  const hasBothGroups = ongoing.length > 0 && upcoming.length > 0
  const selected = competitions.find((c) => c.id === competitionId)
  const selectedOngoing = selected?.status === 'ongoing'
  const selectedTesting = showsCompetitionTestingNotice(selected)
  const describedBy =
    [
      preferredCompetitionUnavailable && UNAVAILABLE_HINT_ID,
      selectedOngoing && ONGOING_HINT_ID,
      selectedTesting && TESTING_HINT_ID,
    ]
      .filter(Boolean)
      .join(' ') || undefined

  function renderOptions(list: Competition[]) {
    return list.map((c) => (
      <option key={c.id} value={c.id}>
        {c.name}
        {c.season ? (c.preseason ? ` (começa em ${c.season})` : ` ${c.season}`) : ''}
      </option>
    ))
  }

  function renderCompetitionControl() {
    if (loadingCompetitions) {
      return <p className={styles.loadingText}>Carregando competições...</p>
    }
    if (competitions.length === 0) {
      return <p className={styles.emptyText}>Nenhuma competição disponível no momento.</p>
    }
    return (
      <Select
        id="group-competition"
        value={competitionId}
        onChange={(e) => setCompetitionId(e.target.value)}
        aria-describedby={describedBy}
        required
      >
        {hasBothGroups ? (
          <>
            <optgroup label="Em andamento">{renderOptions(ongoing)}</optgroup>
            <optgroup label="Em breve">{renderOptions(upcoming)}</optgroup>
          </>
        ) : (
          renderOptions(competitions)
        )}
      </Select>
    )
  }

  return (
    <Modal isOpen={isOpen} onClose={handleClose} title="Criar grupo" analyticsId="criar_grupo">
      <Collapse open resizeKey={created ? 'success' : 'form'}>
        {created ? (
          <CreateGroupSuccessView created={created} onClose={handleClose} />
        ) : (
          <form onSubmit={handleSubmit} className={shared.form}>
            {error && <p className={shared.error}>{error}</p>}

            <div className={shared.field}>
              <label className={shared.label} htmlFor="group-name">
                Nome do grupo
              </label>
              <input
                id="group-name"
                className={shared.input}
                type="text"
                placeholder="Ex: Os Craques do Bairro"
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={30}
                required
                autoFocus
              />
            </div>

            <div className={shared.field}>
              <label className={shared.label} htmlFor="group-competition">
                Competição
              </label>
              {renderCompetitionControl()}
              {preferredCompetitionUnavailable && (
                <p id={UNAVAILABLE_HINT_ID} role="status" className={styles.statusHint}>
                  A competição do link ainda não está disponível. Escolha outra na lista.
                </p>
              )}
              {selectedOngoing && (
                <p id={ONGOING_HINT_ID} role="status" className={styles.statusHint}>
                  Esse campeonato já começou — dá para criar o grupo e palpitar as rodadas que
                  faltam.
                </p>
              )}
              {selectedTesting && (
                <p id={TESTING_HINT_ID} role="status" className={styles.statusHint}>
                  {COMPETITION_TESTING_NOTICE_TEXT}
                </p>
              )}
            </div>

            <ScoringRulesField
              scoringPreset={scoringPreset}
              setScoringPreset={setScoringPreset}
              pointsExact={pointsExact}
              setPointsExact={setPointsExact}
              pointsWinner={pointsWinner}
              setPointsWinner={setPointsWinner}
              pointsPenalty={pointsPenalty}
              setPointsPenalty={setPointsPenalty}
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
                  max={10}
                  step={1}
                  value={pointsClassified}
                  onChange={(e) => setPointsClassified(Number(e.target.value))}
                />
                <p>
                  Por acertar quem avança no jogo decisivo. Em ida e volta, considera seus dois
                  palpites. 0 desliga.
                </p>
              </div>
            )}

            <VisibilityField
              predictionsVisibility={predictionsVisibility}
              setPredictionsVisibility={setPredictionsVisibility}
            />

            <DoubleMatchField
              doubleMatchEnabled={doubleMatchEnabled}
              setDoubleMatchEnabled={setDoubleMatchEnabled}
            />

            <div className={shared.actions}>
              <Button type="button" variant="secondary" onClick={handleClose} disabled={submitting}>
                Cancelar
              </Button>
              <Button
                type="submit"
                variant="primary"
                disabled={submitting || !name.trim() || !competitionId}
              >
                <StableLabel reserve={['Criar grupo', 'Criando...']}>
                  {submitting ? 'Criando...' : 'Criar grupo'}
                </StableLabel>
              </Button>
            </div>
          </form>
        )}
      </Collapse>
    </Modal>
  )
}
