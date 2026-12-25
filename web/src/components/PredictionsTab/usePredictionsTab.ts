import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
} from 'react'
import { buildApiUrl } from '../../config'
import { trackEvent } from '../../analytics/ga'
import { useMatchRounds } from '../../hooks/useMatchRounds'
import { useNow } from '../../hooks/useNow'
import { apiFetch, CONNECTION_ERROR, readApiError } from '../../lib/api'
import { isListOf, isRecord, UNEXPECTED_RESPONSE } from '../../lib/responseShape'
import {
  applyDefaultRoundFromMatches,
  competitionMatchesQueryOptions,
  matchesQueryErrorMessage,
} from '../../lib/competitionMatches'
import { invalidateGroupPredictions } from '../../lib/groupPredictions'
import { groupsListQueryOptions, invalidateGroupsList } from '../../lib/groupsList'
import { isMatchLocked } from '../../lib/predictionDrafts'
import type { PredictionMap } from '../../lib/predictionOptimistic'
import { draftStorageKey } from '../../lib/predictionDraftStorage'
import { acceptsFrom } from '../../lib/predictionCopy'
import type { Match, Prediction } from '../MatchCard/types'
import { usePredictionDrafts } from './usePredictionDrafts'
import { saveBarState } from './saveBarState'
import { usePredictionsSave } from './usePredictionsSave'
import { usePredictionsReplicate } from './usePredictionsReplicate'

const TICK_MS = 30_000

type ImportSources = Record<string, string[]> | null
type PredictionsResponse = {
  predictions: Prediction[]
  import_completed?: boolean
  import_sources?: Record<string, string[]>
}
type SiblingGroup = {
  id: string
  name: string
  competition_status?: string | null
  points_exact?: number
}

async function fetchOwnPredictions(groupId: string): Promise<{
  predictions: PredictionMap
  importCompleted: boolean
  importSources: ImportSources
}> {
  const res = await apiFetch(
    buildApiUrl('/predictions', new URLSearchParams({ group_id: groupId })),
  )
  if (!res.ok) throw new Error('Erro ao carregar palpites')
  const data: unknown = await res.json()
  if (!isRecord(data) || !isListOf(data.predictions, { match_id: 'string' }))
    throw new Error(UNEXPECTED_RESPONSE)
  const { predictions: list, import_completed, import_sources } = data as PredictionsResponse
  const predictions: PredictionMap = new Map()
  for (const p of list) predictions.set(p.match_id, p)
  return {
    predictions,
    importCompleted: import_completed === true,
    importSources: isRecord(import_sources) ? import_sources : null,
  }
}

async function postPredictionsImport(
  sourceId: string,
  groupId: string,
  onlyMissing: boolean,
): Promise<{ imported: number; skipped: number }> {
  const res = await apiFetch(buildApiUrl('/predictions/import'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      source_group_id: sourceId,
      target_group_id: groupId,
      ...(onlyMissing ? { only_missing: true } : {}),
    }),
  }).catch(() => {
    throw new Error(CONNECTION_ERROR)
  })
  if (!res.ok) throw new Error(await readApiError(res, 'Erro ao importar palpites'))
  const data = (await res.json()) as { imported?: number; locked_skipped?: number }
  return { imported: data.imported ?? 0, skipped: data.locked_skipped ?? 0 }
}

function importResultMessage(imported: number, skipped: number): string {
  const skippedMsg =
    skipped === 0
      ? ''
      : skipped === 1
        ? '1 palpite já bloqueado foi ignorado.'
        : `${skipped} palpites já bloqueados foram ignorados.`
  return [imported > 0 ? '' : 'Nenhum palpite importado.', skippedMsg].filter(Boolean).join(' ')
}

function pickImportSource(options: { id: string }[], id: string): string {
  return options.some((g) => g.id === id) ? id : (options[0]?.id ?? '')
}

function usePredictionsFetch(
  groupId: string,
  competitionId: string,
  requestedRound: string | null | undefined,
  onRequestedRoundApplied: (() => void) | undefined,
  confirmedRef: MutableRefObject<PredictionMap>,
) {
  const matchesQuery = useQuery(competitionMatchesQueryOptions(competitionId))
  const [predictions, setPredictions] = useState<PredictionMap>(new Map())
  const [importCompleted, setImportCompleted] = useState(false)
  const [importSources, setImportSources] = useState<ImportSources>(null)
  const [predictionsLoading, setPredictionsLoading] = useState(true)
  const [predictionsError, setPredictionsError] = useState<string | null>(null)
  const [roundIndex, setRoundIndex] = useState(0)
  const requested = useRef({ round: requestedRound, onApplied: onRequestedRoundApplied })
  const appliedDefaultRoundKey = useRef<string | null>(null)
  useEffect(() => {
    requested.current = { round: requestedRound, onApplied: onRequestedRoundApplied }
  })

  useEffect(() => {
    let active = true
    setImportCompleted(false)
    setImportSources(null)
    setPredictionsLoading(true)
    setPredictionsError(null)

    fetchOwnPredictions(groupId)
      .then((predictionsData) => {
        if (!active) return
        setImportCompleted(predictionsData.importCompleted)
        setImportSources(predictionsData.importSources)
        confirmedRef.current = predictionsData.predictions
        setPredictions(predictionsData.predictions)
      })
      .catch((e: Error) => {
        if (active) setPredictionsError(e.message)
      })
      .finally(() => {
        if (active) setPredictionsLoading(false)
      })
    return () => {
      active = false
    }
  }, [groupId, confirmedRef])

  useLayoutEffect(() => {
    if (!matchesQuery.data || matchesQuery.isFetching) return
    const key = `${groupId}:${competitionId}`
    if (appliedDefaultRoundKey.current === key) return
    appliedDefaultRoundKey.current = key
    const { round, onApplied } = requested.current
    applyDefaultRoundFromMatches(
      matchesQuery.data.matches,
      matchesQuery.data.default_round,
      setRoundIndex,
      round,
    )
    if (round) onApplied?.()
  }, [groupId, competitionId, matchesQuery.data, matchesQuery.isFetching])

  const matchesError = matchesQueryErrorMessage(matchesQuery.error, matchesQuery.isError)

  return {
    matches: matchesQuery.data?.matches ?? [],
    predictions,
    setPredictions,
    predictionsLoaded: !predictionsLoading && predictionsError === null,
    loading: matchesQuery.isPending || predictionsLoading,
    error: matchesError ?? predictionsError,
    roundIndex,
    setRoundIndex,
    defaultRound: matchesQuery.data?.default_round ?? null,
    importCompleted,
    setImportCompleted,
    importSources,
    setImportSources,
  }
}

function mergeFetchedPredictions(
  fetched: PredictionMap,
  current: PredictionMap,
  savedSince: Set<string>,
): PredictionMap {
  const merged = new Map(fetched)
  for (const matchId of savedSince) {
    const saved = current.get(matchId)
    if (saved) merged.set(matchId, saved)
  }
  return merged
}

/**
 * Palpites que cada grupo irmão ainda pode trazer: jogos abertos sem palpite aqui.
 * Recalcula a cada palpite salvo, sem nova ida à API, e descarta jogos que
 * travaram com a página aberta.
 */
function deriveImportOptions(
  otherGroups: SiblingGroup[],
  importSources: ImportSources,
  predictions: PredictionMap,
  matches: Match[],
  importCompleted: boolean,
  importExpanded: boolean,
) {
  const open = new Set(matches.filter((m) => !isMatchLocked(m, undefined)).map((m) => m.id))
  const missing = (id: string) =>
    (importSources?.[id] ?? []).filter((matchId) => open.has(matchId) && !predictions.has(matchId))
      .length
  const withMissing = otherGroups.map((g) => ({ id: g.id, name: g.name, missing: missing(g.id) }))
  if (importSources === null) {
    return { importPending: !importCompleted && withMissing.length > 0, importOptions: withMissing }
  }
  const importable = withMissing.filter((g) => g.missing > 0).sort((a, b) => b.missing - a.missing)
  return {
    importPending: importable.length > 0,
    importOptions: importExpanded ? withMissing : importable,
  }
}

function useSiblingGroups(
  groupId: string,
  competitionId: string,
  userId: string | undefined,
): SiblingGroup[] {
  const groupsQuery = useQuery(groupsListQueryOptions(userId))
  return (groupsQuery.data?.groups ?? []).filter(
    (g) => g.competition_id === competitionId && g.id !== groupId,
  )
}

type ImportInput = {
  groupId: string
  competitionId: string
  userId: string | undefined
  matches: Match[]
  predictions: PredictionMap
  setPredictions: Dispatch<SetStateAction<PredictionMap>>
  confirmedRef: MutableRefObject<PredictionMap>
  importCompleted: boolean
  setImportCompleted: Dispatch<SetStateAction<boolean>>
  importSources: ImportSources
  setImportSources: Dispatch<SetStateAction<ImportSources>>
  pointsExact: number
}

function usePredictionsImport({
  groupId,
  competitionId,
  userId,
  matches,
  predictions,
  setPredictions,
  confirmedRef,
  importCompleted,
  setImportCompleted,
  importSources,
  setImportSources,
  pointsExact,
}: ImportInput) {
  const queryClient = useQueryClient()
  const scope = useRef({ active: true })
  const siblings = useSiblingGroups(groupId, competitionId, userId)
  const otherGroups = siblings.filter((g) =>
    acceptsFrom({ points_exact: g.points_exact ?? 3 }, { points_exact: pointsExact }),
  )
  const savedDuringRefresh = useRef<Set<string> | null>(null)
  function noteSaved(matchIds: string[]) {
    for (const id of matchIds) savedDuringRefresh.current?.add(id)
  }
  const [importExpanded, setImportExpanded] = useState(false)
  const [importSourceId, setImportSourceId] = useState<string>('')
  const [importing, setImporting] = useState(false)
  const [importedFromName, setImportedFromName] = useState<string | null>(null)
  const [importFeedback, setImportFeedback] = useState<
    { kind: 'ok' | 'error'; message: string } | null
  >(null)

  useEffect(() => {
    const current = { active: true }
    scope.current = current
    setImportSourceId('')
    setImporting(false)
    setImportFeedback(null)
    setImportExpanded(false)
    setImportedFromName(null)
    return () => {
      current.active = false
      savedDuringRefresh.current = null
    }
  }, [groupId, competitionId, userId])

  const { importPending, importOptions } = deriveImportOptions(
    otherGroups,
    importSources,
    predictions,
    matches,
    importCompleted,
    importExpanded,
  )
  const selectedSourceId = pickImportSource(importOptions, importSourceId)

  async function handleImport() {
    const current = scope.current
    const sourceId = selectedSourceId
    const onlyMissing = importSources !== null && !importExpanded
    if (!sourceId || !current.active) return
    trackEvent('click_predictions_importar')
    setImporting(true)
    setImportFeedback(null)
    try {
      const { imported, skipped } = await postPredictionsImport(sourceId, groupId, onlyMissing)
      if (!current.active) return
      const msg = importResultMessage(imported, skipped)
      if (imported > 0) {
        setImportCompleted(true)
        setImportedFromName(otherGroups.find((g) => g.id === sourceId)?.name ?? null)
        setImportExpanded(false)
        invalidateGroupsList(queryClient)
        invalidateGroupPredictions(queryClient)
      }
      if (msg) setImportFeedback({ kind: 'ok', message: msg })
      const savedSince = new Set<string>()
      savedDuringRefresh.current = savedSince
      try {
        const refreshed = await fetchOwnPredictions(groupId)
        if (current.active) {
          confirmedRef.current = mergeFetchedPredictions(
            refreshed.predictions,
            confirmedRef.current,
            savedSince,
          )
          setPredictions(confirmedRef.current)
          if (refreshed.importSources) setImportSources(refreshed.importSources)
        }
      } catch {
        if (current.active)
          setImportFeedback({
            kind: 'error',
            message: [msg, 'Não foi possível atualizar os palpites na tela. Recarregue a página.']
              .filter(Boolean)
              .join(' '),
          })
      } finally {
        if (savedDuringRefresh.current === savedSince) savedDuringRefresh.current = null
      }
    } catch (e) {
      if (current.active) setImportFeedback({ kind: 'error', message: (e as Error).message })
    } finally {
      if (current.active) setImporting(false)
    }
  }

  return {
    importExpanded,
    setImportExpanded,
    siblings,
    otherGroups,
    importOptions,
    importPending,
    importSourceId: selectedSourceId,
    setImportSourceId,
    importing,
    importFeedback,
    importedFromName,
    handleImport,
    noteSaved,
  }
}

/**
 * `userId` liga a guarda dos rascunhos no navegador; sem ele, ficam só na memória.
 * `requestedRound` vem do `?rodada=` do painel e abre a aba nessa rodada em vez da
 * padrão. `onRequestedRoundApplied` avisa quando ela foi aplicada.
 */
export function usePredictionsTab(
  groupId: string,
  competitionId: string,
  userId?: string,
  requestedRound?: string | null,
  onRequestedRoundApplied?: () => void,
  pointsExact = 3,
) {
  const confirmedRef = useRef<PredictionMap>(new Map())

  useEffect(() => {
    confirmedRef.current = new Map()
  }, [groupId])

  const {
    matches,
    predictions,
    setPredictions,
    predictionsLoaded,
    loading,
    error,
    roundIndex,
    setRoundIndex,
    defaultRound,
    importCompleted,
    setImportCompleted,
    importSources,
    setImportSources,
  } = usePredictionsFetch(
    groupId,
    competitionId,
    requestedRound,
    onRequestedRoundApplied,
    confirmedRef,
  )
  const groupsPending = useQuery(groupsListQueryOptions(userId)).isPending

  const allMatchesRef = useRef(matches)
  allMatchesRef.current = matches

  const now = useNow(
    TICK_MS,
    matches.map((m) => m.start_time),
  )

  const {
    unsavedDrafts,
    unsavedRounds,
    handleDraftChange,
    handlePenaltyDraftChange,
    settleDrafts,
    typedDraft,
  } = usePredictionDrafts(
    userId ? draftStorageKey(userId, groupId) : null,
    matches,
    predictions,
    now,
    predictionsLoaded,
  )

  const {
    importExpanded,
    setImportExpanded,
    siblings,
    otherGroups,
    importOptions,
    importPending,
    importSourceId,
    setImportSourceId,
    importing,
    importFeedback,
    importedFromName,
    handleImport,
    noteSaved,
  } = usePredictionsImport({
    groupId,
    competitionId,
    userId,
    matches,
    predictions,
    setPredictions,
    confirmedRef,
    importCompleted,
    setImportCompleted,
    importSources,
    setImportSources,
    pointsExact,
  })

  const {
    roundKeys,
    safeIndex,
    selectedRound,
    roundMatches,
    labelFor,
    knockoutRounds,
    postponedByRound,
    rescheduledByRound,
    prev,
    next,
  } = useMatchRounds(
    matches,
    roundIndex,
    setRoundIndex,
    {
      prev: 'click_predictions_rodada_anterior',
      next: 'click_predictions_proxima_rodada',
    },
    defaultRound,
  )

  const {
    replicateTargets,
    replicateOverflow,
    replicateEnabled,
    replicating,
    replicateFeedback,
    handleReplicateToggle,
    replicate,
    canRetryReplicate,
    retryReplicate,
  } = usePredictionsReplicate(
    { groupId, competitionId, userId, round: selectedRound, pointsExact },
    siblings,
  )
  function replicateSaved(matchIds: string[]) {
    void replicate(matchIds, matches.find((m) => m.id === matchIds[0])?.round ?? selectedRound)
  }

  const save = usePredictionsSave({
    groupId,
    selectedRound,
    roundMatches,
    allMatchesRef,
    predictions,
    setPredictions,
    confirmedRef,
    unsavedDrafts,
    settleDrafts,
    onSaved: (matchIds) => {
      noteSaved(matchIds)
      replicateSaved(matchIds)
    },
  })

  function editDraft(matchId: string, home: string, away: string) {
    save.clearCardErrors([matchId])
    handleDraftChange(matchId, home, away)
  }

  function editPenaltyDraft(matchId: string, winner: 'home' | 'away' | null) {
    save.clearCardErrors([matchId])
    handlePenaltyDraftChange(matchId, winner)
  }

  const saveState = saveBarState({
    roundMatches,
    predictions,
    typedDraft,
    drafts: unsavedDrafts.drafts,
    savingAll: save.savingAll,
    sendable: save.sendable,
    pending: save.pending,
    cardErrors: save.cardErrors,
    confirmed: save.confirmedSeqs,
    otherRoundsUnsaved: [...unsavedRounds].some((round) => round !== selectedRound),
    now,
  })

  const hasOpenMatch = roundMatches.some((m) => !isMatchLocked(m, predictions.get(m.id), now))
  const showSaveBar =
    hasOpenMatch ||
    save.savingAll ||
    save.bulkError !== null ||
    replicating ||
    replicateFeedback.length > 0

  return {
    now,
    importCompleted,
    showSaveBar,
    hasOpenMatch,
    unsavedDrafts,
    unsavedRounds,
    matches,
    predictions,
    loading: loading || groupsPending,
    error,
    roundKeys,
    safeIndex,
    selectedRound,
    roundMatches,
    labelFor,
    knockoutRounds,
    postponedByRound,
    rescheduledByRound,
    prev,
    next,
    setRoundIndex,
    savingAll: save.savingAll,
    savedAll: save.savedAll,
    hasSavedPredictions: save.hasSavedPredictions,
    bulkError: save.bulkError,
    saveState,
    handleSaveAll: save.saveAll,
    importExpanded,
    setImportExpanded,
    otherGroups,
    importOptions,
    importPending,
    importSourceId,
    setImportSourceId,
    importing,
    importFeedback,
    importedFromName,
    handleImport,
    handleCardSave: save.saveOne,
    pendingSaves: save.pending,
    typedDraft,
    cardErrors: save.cardErrors,
    rollbackSeqs: save.rollbackSeqs,
    confirmedSeqs: save.confirmedSeqs,
    replicateTargets,
    replicateOverflow,
    replicateEnabled,
    replicating,
    replicateFeedback,
    handleReplicateToggle,
    canRetryReplicate,
    retryReplicate,
    handleDraftChange: editDraft,
    handlePenaltyDraftChange: editPenaltyDraft,
  }
}
