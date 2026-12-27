import CheckIcon from '../CheckIcon'
import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { buildApiUrl } from '../../config'
import { type JoinGroupEntryMethod, trackJoinGroup } from '../../analytics/funnel'
import { trackEvent } from '../../analytics/ga'
import { apiFetch, CONNECTION_ERROR, readApiError } from '../../lib/api'
import { parseInviteCode, forgetInviteDocument, wasInviteDocumentOpened } from '../../lib/invite'
import Button from '../Button'
import Collapse from '../Collapse'
import Modal from '../Modal'
import styles from './JoinGroupModal.module.css'
import shared from '../modal-shared.module.css'
import StableLabel from '../StableLabel'

interface JoinedGroup {
  id: string
  name: string
}

interface JoinGroupModalProps {
  isOpen: boolean
  onClose: () => void
  onJoined: (group: JoinedGroup) => void
  onJoinedAfterClose: () => void
  initialCode?: string
  autoSubmit?: boolean
}

function joinEntryMethod(fromLink: boolean, inviteCode: string): JoinGroupEntryMethod {
  if (!fromLink) return 'codigo'
  return wasInviteDocumentOpened(inviteCode) ? 'convite_link' : 'convite_antigo'
}

type JoinOutcome =
  | { ok: true; group: JoinedGroup }
  | { ok: false; error: string }

async function postJoinGroup(rawCode: string, initialCode: string): Promise<JoinOutcome> {
  const invite_code = parseInviteCode(rawCode)
  const fromLink = initialCode !== '' && parseInviteCode(initialCode) === invite_code
  const entryMethod = joinEntryMethod(fromLink, invite_code)
  try {
    const res = await apiFetch(buildApiUrl('/groups/join'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ invite_code, entry_method: entryMethod }),
    })
    if (!res.ok) {
      return { ok: false, error: await readApiError(res, 'Erro ao entrar no grupo') }
    }
    const data = (await res.json()) as { group?: JoinedGroup }
    if (!data.group) return { ok: false, error: 'Erro ao entrar no grupo' }
    trackEvent('submit_entrar_grupo')
    trackJoinGroup(entryMethod)
    if (entryMethod === 'convite_link') forgetInviteDocument()
    return { ok: true, group: data.group }
  } catch {
    return { ok: false, error: CONNECTION_ERROR }
  }
}

export default function JoinGroupModal({
  isOpen,
  onClose,
  onJoined,
  onJoinedAfterClose,
  initialCode = '',
  autoSubmit = false,
}: JoinGroupModalProps) {
  const [code, setCode] = useState(initialCode)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [joined, setJoined] = useState<JoinedGroup | null>(null)
  const autoSubmitted = useRef(false)
  const submitGenRef = useRef(0)

  function reset() {
    submitGenRef.current += 1
    setCode(initialCode)
    setError(null)
    setJoined(null)
    setSubmitting(false)
  }

  function handleClose() {
    reset()
    onClose()
  }

  async function submitCode(rawCode: string) {
    const gen = ++submitGenRef.current
    setError(null)
    setSubmitting(true)

    const outcome = await postJoinGroup(rawCode, initialCode)
    const dismissed = submitGenRef.current !== gen
    if (!dismissed) setSubmitting(false)
    if (!outcome.ok) {
      if (!dismissed) setError(outcome.error)
      return
    }
    if (dismissed) {
      onJoinedAfterClose()
      return
    }
    setJoined(outcome.group)
    onJoined(outcome.group)
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    void submitCode(code)
  }

  const submitInitialCode = useEffectEvent(() => void submitCode(initialCode))

  useEffect(() => {
    if (!isOpen || !autoSubmit || autoSubmitted.current) return
    autoSubmitted.current = true
    submitInitialCode()
  }, [isOpen, autoSubmit])

  return (
    <Modal isOpen={isOpen} onClose={handleClose} title="Entrar em grupo" analyticsId="entrar_grupo">
      <Collapse open resizeKey={joined ? 'success' : 'form'}>
        {joined ? (
          <SuccessView joined={joined} onClose={handleClose} />
        ) : (
          <FormView
            code={code}
            setCode={setCode}
            submitting={submitting}
            error={error}
            onSubmit={handleSubmit}
            onCancel={handleClose}
          />
        )}
      </Collapse>
    </Modal>
  )
}

function SuccessView({ joined, onClose }: { joined: JoinedGroup; onClose: () => void }) {
  return (
    <div className={shared.success}>
      <CheckIcon className={shared.successIcon} />
      <h3 className={shared.successTitle}>Você entrou no grupo!</h3>
      <p className={shared.successName}>{joined.name}</p>
      <div className={shared.successCta}>
        <Button variant="primary" className={styles.doneBtn} onClick={onClose}>
          Ir para o grupo
        </Button>
      </div>
    </div>
  )
}

interface FormViewProps {
  code: string
  setCode: (val: string) => void
  submitting: boolean
  error: string | null
  onSubmit: (e: React.FormEvent) => void
  onCancel: () => void
}

function FormView({ code, setCode, submitting, error, onSubmit, onCancel }: FormViewProps) {
  return (
    <form onSubmit={onSubmit} className={shared.form}>
      <div className={styles.hintSlot}>
        <p id="invite-code-hint" className={styles.hint} aria-hidden={error ? true : undefined}>
          Cole o código de convite ou o link compartilhado pelo administrador do grupo.
        </p>
        {error && (
          <p id="invite-code-error" className={`${shared.error} ${styles.slotError}`}>
            {error}
          </p>
        )}
      </div>

      <div className={shared.field}>
        <label className={shared.label} htmlFor="invite-code">
          Código ou link de convite
        </label>
        <input
          id="invite-code"
          className={shared.input}
          type="text"
          placeholder="Ex: ABCD-1234"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          aria-describedby={error ? 'invite-code-error' : 'invite-code-hint'}
          aria-invalid={error ? true : undefined}
          autoFocus
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="characters"
          spellCheck={false}
          required
        />
      </div>

      <div className={shared.actions}>
        <Button type="button" variant="secondary" onClick={onCancel} disabled={submitting}>
          Cancelar
        </Button>
        <Button type="submit" variant="primary" disabled={submitting || !code.trim()}>
          <StableLabel reserve="Entrando...">{submitting ? 'Entrando...' : 'Entrar'}</StableLabel>
        </Button>
      </div>
    </form>
  )
}
