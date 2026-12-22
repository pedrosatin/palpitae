import {
  COMPETITION_TESTING_NOTICE_TEXT,
  showsCompetitionTestingNotice,
} from '../../../lib/competitionTestingNotice'
import shared from '../../modal-shared.module.css'
import Select from '../../Select'
import styles from '../CreateGroupModal.module.css'
import type { CreateGroupForm } from '../hooks/useCreateGroupForm'
import type { Competition } from '../types'

const UNAVAILABLE_HINT_ID = 'group-competition-unavailable'
const ONGOING_HINT_ID = 'group-competition-ongoing'
const TESTING_HINT_ID = 'group-competition-testing'
const PRESEASON_HINT_ID = 'group-competition-preseason'

interface CompetitionFieldProps {
  form: CreateGroupForm
}

function renderOptions(list: Competition[]) {
  return list.map((c) => (
    <option key={c.id} value={c.id}>
      {c.name}
      {c.season ? ` ${c.season}` : ''}
    </option>
  ))
}

export default function CompetitionField({ form }: CompetitionFieldProps) {
  const {
    competitions,
    competitionGroups,
    loadingCompetitions,
    competitionId,
    setCompetitionId,
    preferredCompetitionUnavailable,
  } = form
  const { ongoing, upcoming } = competitionGroups
  const hasBothGroups = ongoing.length > 0 && upcoming.length > 0
  const selected = competitions.find((c) => c.id === competitionId)
  const selectedOngoing = selected?.status === 'ongoing'
  const selectedTesting = showsCompetitionTestingNotice(selected)
  const describedBy =
    [
      preferredCompetitionUnavailable && UNAVAILABLE_HINT_ID,
      selectedOngoing && ONGOING_HINT_ID,
      selected?.preseason && PRESEASON_HINT_ID,
      selectedTesting && TESTING_HINT_ID,
    ]
      .filter(Boolean)
      .join(' ') || undefined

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
          Esse campeonato já começou — dá para criar o grupo e palpitar as rodadas que faltam.
        </p>
      )}
      {selected?.preseason && (
        <p id={PRESEASON_HINT_ID} role="status" className={styles.statusHint}>
          Pré-temporada: o grupo já pode ser criado, e os jogos entram quando a tabela sair.
        </p>
      )}
      {selectedTesting && (
        <p id={TESTING_HINT_ID} role="status" className={styles.statusHint}>
          {COMPETITION_TESTING_NOTICE_TEXT}
        </p>
      )}
    </div>
  )
}
