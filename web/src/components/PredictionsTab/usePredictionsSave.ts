import { useQueryClient } from '@tanstack/react-query'
import {
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
} from 'react'
import { buildApiUrl } from '../../config'
import { useBeforeUnloadWarning } from '../../hooks/useBeforeUnloadWarning'
import { trackEvent } from '../../analytics/ga'
import { apiFetch, CONNECTION_ERROR, readApiError } from '../../lib/api'
import { invalidateGroupPredictions } from '../../lib/groupPredictions'
import { invalidateGroupsList } from '../../lib/groupsList'
import {
  collectRoundDrafts,
  savedBase,
  type RoundDraftPayload,
  type SettledDraft,
  type UnsavedDrafts,
} from '../../lib/predictionDrafts'
import {
  applyPredictionUpdates,
  predictionBase,
  type PredictionMap,
  type PredictionUpdate,
} from '../../lib/predictionOptimistic'
import { plural } from '../../lib/replicateToGroups'
import { isRecord, UNEXPECTED_RESPONSE } from '../../lib/responseShape'
import type { Match, SaveError } from '../MatchCard/types'

const SAVE_TIMEOUT_MS = 10_000
const SAVED_FLASH_MS = 2500
const RETRYABLE_STATUS = new Set([401, 408, 429])

const LOCKED_PICK = 'Jogo já bloqueado. Palpite não salvo.'
const MISSING_PICK = 'Jogo não encontrado neste campeonato. Palpite não salvo.'
const UNSAVED_PICK = 'Palpite não salvo. Tente novamente.'

type BulkSaveResponse = {
  conflicts?: string[]
  saved: string[]
  locked?: string[]
  not_found?: string[]
}

type PutResult = { kind: 'ok'; body: unknown } | { kind: 'refused' | 'failed'; message: string }

type Tokens = Map<string, number>

/**
 * Recusa é a resposta 4xx ao envio de um jogo só, e o jogo volta ao salvo. No
 * envio em lote, qualquer resposta não-ok mantém o valor digitado. Sessão
 * vencida, tempo esgotado e limite de envios deixam o mesmo palpite valer numa
 * nova tentativa, como falha de rede e 5xx.
 */
function isRefusal(status: number): boolean {
  return status >= 400 && status < 500 && !RETRYABLE_STATUS.has(status)
}

async function putPredictions(
  path: string,
  payload: object,
  controller: AbortController,
  fallback: string,
): Promise<PutResult> {
  const timeout = setTimeout(() => controller.abort(), SAVE_TIMEOUT_MS)
  try {
    const res = await apiFetch(buildApiUrl(path), {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    })
    if (!res.ok) {
      const kind = isRefusal(res.status) ? 'refused' : 'failed'
      return { kind, message: await readApiError(res, fallback) }
    }
    return { kind: 'ok', body: await res.json() }
  } catch {
    return { kind: 'failed', message: CONNECTION_ERROR }
  } finally {
    clearTimeout(timeout)
  }
}

function isBulkResponse(body: unknown): body is BulkSaveResponse {
  return isRecord(body) && Array.isArray(body.saved)
}

function bulkRejectionMessage(sent: string[], data: BulkSaveResponse): string | null {
  const saved = new Set(data.saved)
  const rejected = sent.filter((id) => !saved.has(id))
  if (rejected.length === 0) return null
  if (data.conflicts?.length)
    return 'O jogo ou o palpite mudou. Recarregue a página para conferir os palpites não salvos.'
  const locked = rejected.filter((id) => data.locked?.includes(id)).length
  const notFound = rejected.filter((id) => data.not_found?.includes(id)).length
  const other = rejected.length - locked - notFound
  const accepted = sent.length - rejected.length
  return [
    accepted > 0 && plural(accepted, 'palpite salvo.', 'palpites salvos.'),
    locked > 0 &&
      plural(locked, 'jogo já bloqueado ficou de fora.', 'jogos já bloqueados ficaram de fora.'),
    notFound > 0 &&
      plural(
        notFound,
        'jogo não foi encontrado neste campeonato.',
        'jogos não foram encontrados neste campeonato.',
      ),
    other > 0 && plural(other, 'palpite não foi salvo.', 'palpites não foram salvos.'),
    locked + notFound > 0 ? 'Recarregue a página para atualizar os jogos.' : 'Tente novamente.',
  ]
    .filter(Boolean)
    .join(' ')
}

function toUpdate(pick: RoundDraftPayload): PredictionUpdate {
  return {
    matchId: pick.match_id,
    home: pick.predicted_home_score,
    away: pick.predicted_away_score,
    penaltyWinner: pick.predicted_penalty_winner ?? null,
  }
}

function updateKey({ home, away, penaltyWinner }: PredictionUpdate) {
  return predictionBase(home, away, penaltyWinner)
}

function bumped(prev: Map<string, number>, matchIds: string[]) {
  const next = new Map(prev)
  for (const id of matchIds) next.set(id, (next.get(id) ?? 0) + 1)
  return next
}

function useSaveBarStatus(selectedRound: string | undefined) {
  const [savingAll, setSavingAll] = useState(false)
  const [savedRound, setSavedRound] = useState<{ round: string | undefined } | null>(null)
  const savedAll = savedRound !== null && savedRound.round === selectedRound
  const [hasSavedPredictions, setHasSavedPredictions] = useState(false)
  const [bulkErrorState, setBulkErrorState] = useState<{
    round: string | undefined
    message: string
  } | null>(null)
  const bulkError =
    bulkErrorState && bulkErrorState.round === selectedRound ? bulkErrorState.message : null
  const setBulkError = (message: string | null) =>
    setBulkErrorState(message === null ? null : { round: selectedRound, message })
  const flashTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const roundViewRef = useRef(0)

  useEffect(() => {
    roundViewRef.current += 1
    clearTimeout(flashTimer.current)
    setSavedRound(null)
    setBulkErrorState(null)
  }, [selectedRound])

  useEffect(() => () => clearTimeout(flashTimer.current), [])

  function clearResult() {
    clearTimeout(flashTimer.current)
    setSavedRound(null)
    setBulkErrorState(null)
  }

  function flashSaved() {
    setSavedRound({ round: selectedRound })
    flashTimer.current = setTimeout(() => setSavedRound(null), SAVED_FLASH_MS)
  }

  return {
    savingAll,
    setSavingAll,
    savedAll,
    hasSavedPredictions,
    setHasSavedPredictions,
    bulkError,
    setBulkError,
    clearResult,
    flashSaved,
    roundViewRef,
  }
}

type SaveInput = {
  groupId: string
  selectedRound: string | undefined
  roundMatches: Match[]
  allMatchesRef: MutableRefObject<Match[]>
  predictions: PredictionMap
  setPredictions: Dispatch<SetStateAction<PredictionMap>>
  confirmedRef: MutableRefObject<PredictionMap>
  unsavedDrafts: UnsavedDrafts
  settleDrafts: (settled: SettledDraft[]) => void
  onSaved: (matchIds: string[]) => void
}

/**
 * Envio dos palpites da aba. O rascunho fica guardado até a resposta: só a
 * confirmação do servidor muda o palpite salvo, falha que aceita nova tentativa
 * não mexe no que foi digitado e recusa devolve o jogo ao salvo no mesmo quadro
 * do erro.
 */
export function usePredictionsSave({
  groupId,
  selectedRound,
  roundMatches,
  allMatchesRef,
  predictions,
  setPredictions,
  confirmedRef,
  unsavedDrafts: { drafts, penaltyDrafts },
  settleDrafts,
  onSaved,
}: SaveInput) {
  const queryClient = useQueryClient()
  const status = useSaveBarStatus(selectedRound)
  const [pending, setPending] = useState(() => new Map<string, { token: number; key: string }>())
  useBeforeUnloadWarning(pending.size > 0)
  const [cardErrors, setCardErrors] = useState(() => new Map<string, SaveError>())
  const [rollbackSeqs, setRollbackSeqs] = useState(() => new Map<string, number>())
  const [confirmedSeqs, setConfirmedSeqs] = useState(() => new Map<string, number>())
  const issuedRef = useRef(new Map<string, number>())
  const appliedRef = useRef(new Map<string, number>())
  const controllersRef = useRef(new Map<string, AbortController>())
  const bulkControllerRef = useRef<AbortController | null>(null)
  const scopeSeqRef = useRef(0)

  useEffect(() => {
    const controllers = controllersRef.current
    function abandon() {
      scopeSeqRef.current += 1
      for (const controller of controllers.values()) controller.abort()
      controllers.clear()
      bulkControllerRef.current?.abort()
      bulkControllerRef.current = null
    }
    abandon()
    issuedRef.current.clear()
    appliedRef.current.clear()
    setPending(new Map())
    setCardErrors(new Map())
    setRollbackSeqs(new Map())
    setConfirmedSeqs(new Map())
    return abandon
  }, [groupId])

  const sendable = collectRoundDrafts({
    roundMatches,
    drafts,
    penaltyDrafts,
    predictions,
  }).filter((pick) => pending.get(pick.match_id)?.key !== updateKey(toUpdate(pick)))

  function clearCardErrors(matchIds: string[]) {
    setCardErrors((prev) => {
      if (!matchIds.some((id) => prev.has(id))) return prev
      const next = new Map(prev)
      for (const id of matchIds) next.delete(id)
      return next
    })
  }

  function issue(items: PredictionUpdate[]): Tokens {
    const tokens: Tokens = new Map()
    const sent: typeof pending = new Map()
    for (const item of items) {
      const token = (issuedRef.current.get(item.matchId) ?? 0) + 1
      issuedRef.current.set(item.matchId, token)
      tokens.set(item.matchId, token)
      sent.set(item.matchId, { token, key: updateKey(item) })
    }
    setPending((prev) => new Map([...prev, ...sent]))
    clearCardErrors(items.map((item) => item.matchId))
    return tokens
  }

  function release(tokens: Tokens) {
    setPending((prev) => new Map([...prev].filter(([id, sent]) => tokens.get(id) !== sent.token)))
  }

  function isLatest(tokens: Tokens) {
    return ({ matchId }: PredictionUpdate) => issuedRef.current.get(matchId) === tokens.get(matchId)
  }

  function confirm(items: PredictionUpdate[], tokens: Tokens) {
    const fresh = items.filter(
      ({ matchId }) => tokens.get(matchId)! > (appliedRef.current.get(matchId) ?? 0),
    )
    if (fresh.length === 0) return
    for (const { matchId } of fresh) appliedRef.current.set(matchId, tokens.get(matchId)!)
    const before = confirmedRef.current
    const after = applyPredictionUpdates(before, fresh, allMatchesRef.current)
    confirmedRef.current = after
    settleDrafts(
      fresh.map((item) => ({
        ...item,
        fromBase: savedBase(before.get(item.matchId)),
        toBase: savedBase(after.get(item.matchId)),
      })),
    )
    setPredictions(after)
    const shown = fresh.filter(isLatest(tokens)).map((item) => item.matchId)
    setConfirmedSeqs((prev) => bumped(prev, shown))
  }

  function reject(
    items: PredictionUpdate[],
    tokens: Tokens,
    kind: 'refused' | 'failed',
    errorFor: (matchId: string) => SaveError,
  ) {
    const active = items.filter(isLatest(tokens))
    if (active.length === 0) return
    setCardErrors((prev) => {
      const next = new Map(prev)
      for (const { matchId } of active) next.set(matchId, errorFor(matchId))
      return next
    })
    if (kind === 'failed') return
    settleDrafts(
      active.map((item) => {
        const base = savedBase(confirmedRef.current.get(item.matchId))
        return { ...item, fromBase: base, toBase: base }
      }),
    )
    setRollbackSeqs((prev) =>
      bumped(
        prev,
        active.map((item) => item.matchId),
      ),
    )
  }

  function invalidate() {
    void invalidateGroupsList(queryClient)
    void invalidateGroupPredictions(queryClient)
  }

  function expected(matchId: string) {
    const match = roundMatches.find((m) => m.id === matchId)
    if (!match) throw new Error('Jogo fora da rodada')
    const pick = predictions.get(matchId)
    if (pick && pick.revision === undefined) return undefined
    return {
      home_team_id: match.home_team_id,
      away_team_id: match.away_team_id,
      revision: pick?.revision ?? 0,
    }
  }

  async function saveOne(
    matchId: string,
    home: number,
    away: number,
    penaltyWinner: 'home' | 'away' | null,
  ) {
    const item = { matchId, home, away, penaltyWinner }
    const scope = scopeSeqRef.current
    const tokens = issue([item])
    controllersRef.current.get(matchId)?.abort()
    const controller = new AbortController()
    controllersRef.current.set(matchId, controller)
    const result = await putPredictions(
      '/predictions',
      {
        group_id: groupId,
        expected: expected(matchId),
        match_id: matchId,
        predicted_home_score: home,
        predicted_away_score: away,
        predicted_penalty_winner: penaltyWinner,
      },
      controller,
      'Erro ao salvar palpite',
    )
    if (controllersRef.current.get(matchId) === controller) controllersRef.current.delete(matchId)
    if (scopeSeqRef.current !== scope) return
    release(tokens)
    if (!isLatest(tokens)(item)) return
    if (result.kind !== 'ok') {
      reject([item], tokens, result.kind, () => ({ message: result.message, announce: true }))
      return
    }
    confirm([item], tokens)
    invalidate()
    status.setHasSavedPredictions(true)
    onSaved([matchId])
  }

  async function saveAll() {
    const payload = sendable.map((pick) => ({ ...pick, expected: expected(pick.match_id) }))
    if (payload.length === 0 || bulkControllerRef.current) return
    trackEvent('click_predictions_salvar_todos', {
      count: payload.length,
      round: selectedRound ?? '',
    })
    const items = payload.map(toUpdate)
    const roundView = status.roundViewRef.current
    const scope = scopeSeqRef.current
    const controller = new AbortController()
    bulkControllerRef.current = controller
    status.clearResult()
    status.setSavingAll(true)
    clearCardErrors(roundMatches.map((match) => match.id))
    const tokens = issue(items)

    const result = await putPredictions(
      '/predictions/bulk',
      { group_id: groupId, predictions: payload },
      controller,
      'Erro ao salvar palpites',
    )
    status.setSavingAll(false)
    if (scopeSeqRef.current !== scope) return
    bulkControllerRef.current = null
    release(tokens)
    const sameRound = status.roundViewRef.current === roundView

    if (result.kind !== 'ok' || !isBulkResponse(result.body)) {
      const message = result.kind === 'ok' ? UNEXPECTED_RESPONSE : result.message
      reject(items, tokens, 'failed', () => ({ message, announce: false }))
      if (sameRound) status.setBulkError(message)
      return
    }

    const data = result.body
    const saved = new Set(data.saved)
    const locked = new Set(data.locked)
    const conflicts = new Set(data.conflicts)
    const missing = new Set(data.not_found)
    const accepted = items.filter((item) => saved.has(item.matchId))
    const left = items.filter((item) => !saved.has(item.matchId))
    const gone = left.filter(
      ({ matchId }) => locked.has(matchId) || missing.has(matchId) || conflicts.has(matchId),
    )
    confirm(accepted, tokens)
    reject(gone, tokens, 'refused', (id) => ({
      message: conflicts.has(id)
        ? 'Recarregue a página para conferir o jogo e o palpite.'
        : locked.has(id)
          ? LOCKED_PICK
          : MISSING_PICK,
      announce: false,
    }))
    reject(
      left.filter((item) => !gone.includes(item)),
      tokens,
      'failed',
      () => ({ message: UNSAVED_PICK, announce: false }),
    )
    invalidate()
    if (accepted.length > 0) onSaved(accepted.map((item) => item.matchId))
    if (!sameRound) return
    if (accepted.length > 0) status.setHasSavedPredictions(true)
    const rejected = bulkRejectionMessage(
      items.map((item) => item.matchId),
      data,
    )
    if (rejected) status.setBulkError(rejected)
    else status.flashSaved()
  }

  return {
    savingAll: status.savingAll,
    savedAll: status.savedAll,
    hasSavedPredictions: status.hasSavedPredictions,
    bulkError: status.bulkError,
    sendable,
    pending,
    cardErrors,
    clearCardErrors,
    rollbackSeqs,
    confirmedSeqs,
    saveOne,
    saveAll,
  }
}
