import Button from '../Button'
import Collapse from '../Collapse'
import Modal from '../Modal'
import shared from '../modal-shared.module.css'
import CompetitionField from './components/CompetitionField'
import CreateGroupSuccessView from './components/CreateGroupSuccessView'
import GroupRulesSection from './components/GroupRulesSection'
import { useCreateGroupForm } from './hooks/useCreateGroupForm'
import type { CreatedGroup } from './types'
import StableLabel from '../StableLabel'

interface CreateGroupModalProps {
  isOpen: boolean
  onClose: () => void
  onCreated: (group: CreatedGroup) => void
  preferredCompetitionSlug?: string
}

export default function CreateGroupModal({
  isOpen,
  onClose,
  onCreated,
  preferredCompetitionSlug,
}: CreateGroupModalProps) {
  const form = useCreateGroupForm({ isOpen, onClose, onCreated, preferredCompetitionSlug })
  const { name, setName, competitionId, submitting, error, created, handleClose, handleSubmit } =
    form

  return (
    <Modal isOpen={isOpen} onClose={handleClose} title="Criar grupo" analyticsId="criar_grupo">
      <Collapse open resizeKey={created ? 'success' : 'form'}>
        {created ? (
          <CreateGroupSuccessView created={created} onClose={handleClose} />
        ) : (
          <form onSubmit={handleSubmit} className={shared.form}>
            {error && (
              <p className={shared.error} role="alert">
                {error}
              </p>
            )}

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

            <CompetitionField form={form} />

            <GroupRulesSection form={form} />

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
