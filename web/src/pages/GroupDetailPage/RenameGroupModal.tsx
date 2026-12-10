import { useQueryClient } from '@tanstack/react-query'
import { useState, useEffect } from 'react'
import Modal from '../../components/Modal'
import Button from '../../components/Button'
import { apiFetch, CONNECTION_ERROR, readApiError } from '../../lib/api'
import { buildApiUrl } from '../../config'
import { invalidateGroupsList } from '../../lib/groupsList'
import { trackEvent } from '../../analytics/ga'
import styles from './GroupDetailPage.module.css'
import StableLabel from '../../components/StableLabel'
import shared from '../../components/modal-shared.module.css'

interface RenameGroupModalProps {
  isOpen: boolean
  onClose: () => void
  groupId: string
  currentName: string
  currentPointsClassified?: number
  currentJoinRequestsEnabled?: boolean
  currentDoubleMatchEnabled?: boolean
  onPointsClassifiedChanged?: (points: number) => void | Promise<void>
  onRenamed: (newName: string) => void
  onJoinRequestsEnabledChanged?: (enabled: boolean) => void
  onDoubleMatchEnabledChanged?: (enabled: boolean) => void
}

export function RenameGroupModal({
  isOpen,
  onClose,
  groupId,
  currentName,
  onRenamed,
  currentPointsClassified,
  currentJoinRequestsEnabled,
  currentDoubleMatchEnabled,
  onPointsClassifiedChanged,
  onJoinRequestsEnabledChanged,
  onDoubleMatchEnabledChanged,
}: RenameGroupModalProps) {
  const queryClient = useQueryClient()
  const [pointsClassified, setPointsClassified] = useState(currentPointsClassified ?? 0)
  const [joinRequestsEnabled, setJoinRequestsEnabled] = useState(
    currentJoinRequestsEnabled ?? true,
  )
  const [doubleMatchEnabled, setDoubleMatchEnabled] = useState(
    currentDoubleMatchEnabled ?? true,
  )
  const [renameValue, setRenameValue] = useState(currentName)
  const [renaming, setRenaming] = useState(false)
  const [renameError, setRenameError] = useState<string | null>(null)

  useEffect(() => {
    if (isOpen) {
      setRenameValue(currentName)
      setPointsClassified(currentPointsClassified ?? 0)
      setJoinRequestsEnabled(currentJoinRequestsEnabled ?? true)
      setDoubleMatchEnabled(currentDoubleMatchEnabled ?? true)
      setRenameError(null)
    }
  }, [
    isOpen,
    currentName,
    currentPointsClassified,
    currentJoinRequestsEnabled,
    currentDoubleMatchEnabled,
  ])

  async function submitRename(event: React.FormEvent) {
    event.preventDefault()

    const name = renameValue.trim()
    if (name.length < 2 || name.length > 30) {
      setRenameError('Nome deve ter entre 2 e 30 caracteres')
      return
    }

    if (!Number.isInteger(pointsClassified) || pointsClassified < 0 || pointsClassified > 10) {
      setRenameError('Pontos de classificado devem ser um inteiro entre 0 e 10')
      return
    }

    setRenaming(true)
    setRenameError(null)

    const joinRequestsChanged =
      currentJoinRequestsEnabled !== undefined &&
      currentJoinRequestsEnabled !== joinRequestsEnabled
    const doubleMatchChanged =
      currentDoubleMatchEnabled !== undefined && currentDoubleMatchEnabled !== doubleMatchEnabled

    try {
      const res = await apiFetch(buildApiUrl(`/groups/${encodeURIComponent(groupId)}`), {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name,
          ...(currentPointsClassified !== undefined && currentPointsClassified !== pointsClassified
            ? { points_classified: pointsClassified }
            : {}),
          ...(joinRequestsChanged ? { join_requests_enabled: joinRequestsEnabled } : {}),
          ...(doubleMatchChanged ? { double_match_enabled: doubleMatchEnabled } : {}),
        }),
      }).catch(() => {
        throw new Error(CONNECTION_ERROR)
      })

      if (!res.ok) throw new Error(await readApiError(res, 'Erro ao renomear grupo'))

      trackEvent('submit_renomear_grupo')
      void invalidateGroupsList(queryClient)
      onRenamed(name)
      if (joinRequestsChanged) onJoinRequestsEnabledChanged?.(joinRequestsEnabled)
      if (doubleMatchChanged) onDoubleMatchEnabledChanged?.(doubleMatchEnabled)
      if (currentPointsClassified !== undefined && currentPointsClassified !== pointsClassified) {
        void queryClient.invalidateQueries({
          predicate: (query) => query.queryKey[0] !== 'groups' || query.queryKey[1] !== 'detail',
          refetchType: 'none',
        })
        await onPointsClassifiedChanged?.(pointsClassified)
      }
      onClose()
    } catch (e: unknown) {
      setRenameError(e instanceof Error ? e.message : 'Erro ao renomear grupo')
    } finally {
      setRenaming(false)
    }
  }

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={currentPointsClassified === undefined ? 'Editar nome do grupo' : 'Configurar grupo'}
      analyticsId="configurar_grupo"
    >
      <form onSubmit={submitRename} className={styles.renameForm}>
        <div className={shared.field}>
          <label className={shared.label} htmlFor="edit-group-name">
            Nome do grupo
          </label>
          <input
            id="edit-group-name"
            className={styles.renameInput}
            type="text"
            value={renameValue}
            onChange={(e) => setRenameValue(e.target.value)}
            maxLength={30}
            placeholder="Nome do grupo"
            autoFocus
          />
        </div>
        {currentPointsClassified !== undefined && (
          <>
            <div className={shared.field}>
              <label className={shared.label} htmlFor="edit-points-classified">
                Bônus classificado
              </label>
              <input
                id="edit-points-classified"
                className={styles.renameInput}
                type="number"
                min={0}
                max={10}
                step={1}
                value={pointsClassified}
                onChange={(e) => setPointsClassified(Number(e.target.value))}
              />
            </div>
            <p>
              Por acertar quem avança no jogo decisivo. Em ida e volta, considera seus dois
              palpites. 0 desliga. Alterar este valor recalcula os pontos dos jogos já encerrados.
            </p>
          </>
        )}
        {currentJoinRequestsEnabled !== undefined && (
          <label htmlFor="edit-join-requests" className={styles.joinRequestsLabel}>
            <input
              id="edit-join-requests"
              type="checkbox"
              checked={joinRequestsEnabled}
              onChange={(e) => setJoinRequestsEnabled(e.target.checked)}
            />
            Aceitar pedidos de entrada pelo link do grupo
          </label>
        )}
        {currentDoubleMatchEnabled !== undefined && (
          <label htmlFor="edit-double-match" className={styles.joinRequestsLabel}>
            <input
              id="edit-double-match"
              type="checkbox"
              checked={doubleMatchEnabled}
              onChange={(e) => {
                trackEvent('click_configurar_grupo_jogo_em_dobro', {
                  enabled: e.target.checked,
                })
                setDoubleMatchEnabled(e.target.checked)
              }}
            />
            Jogo em dobro (um jogo da rodada vale o dobro dos pontos)
          </label>
        )}
        {renameError && <p className={styles.renameError}>{renameError}</p>}
        <div className={styles.renameActions}>
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" disabled={renaming}>
            <StableLabel reserve="Salvando...">{renaming ? 'Salvando...' : 'Salvar'}</StableLabel>
          </Button>
        </div>
      </form>
    </Modal>
  )
}

export default RenameGroupModal
