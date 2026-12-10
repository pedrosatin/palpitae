import { useQuery } from '@tanstack/react-query'
import { buildApiUrl } from '../config'
import { apiFetch } from '../lib/api'
import { parsePeriodStandings, type PeriodStandings } from '../lib/periodStandings'
import { UNEXPECTED_RESPONSE } from '../lib/responseShape'

export function periodStandingsQueryKey(groupId: string) {
  return ['groups', 'period-standings', groupId] as const
}

const PERIOD_STANDINGS_STALE_TIME_MS = 30_000

function fetchPeriodStandings(groupId: string, signal?: AbortSignal): Promise<PeriodStandings> {
  return apiFetch(buildApiUrl(`/groups/${encodeURIComponent(groupId)}/period-standings`), {
    signal,
  }).then((r) => {
    if (!r.ok) throw new Error('Erro ao carregar o recorte')
    return r.json() as Promise<unknown>
  }).then((body) => {
    const parsed = parsePeriodStandings(body)
    if (!parsed) throw new Error(UNEXPECTED_RESPONSE)
    return parsed
  })
}

/**
 * Carrega `GET /groups/:id/period-standings`, só quando um recorte além da
 * temporada está aberto. Falha vira estado de erro no seletor, sem trocar o
 * ranking da temporada.
 */
export function usePeriodStandings(groupId: string, enabled: boolean) {
  const query = useQuery({
    queryKey: periodStandingsQueryKey(groupId),
    queryFn: ({ signal }) => fetchPeriodStandings(groupId, signal),
    enabled,
    staleTime: PERIOD_STANDINGS_STALE_TIME_MS,
    retry: false,
  })

  return {
    data: query.data ?? null,
    loading: enabled && query.isPending,
    error: enabled && query.isError,
  }
}
