import { useEffect, useRef } from 'react'
import type { GroupWithStats } from '../../components/GroupCard'
import { deadlineBanner, sortByUrgency } from '../../lib/dashboardStatus'
import { readVisitShape, writeVisitShape, type VisitShape } from '../../lib/visitShape'
import { useSeasonInvites } from './hooks/useSeasonInvites'

const SCOPE = 'painel'
const MIN_ROW_HEIGHT_PX = 68
const MAX_LINES = 4

export const BANNER = { none: 0, pending: 1, clear: 2 } as const

type CardLines = { summary: number; status: number }

export type PainelShape = {
  active: CardLines[]
  finished: CardLines[]
  pending: number
  share: number
  banner: number
  bannerLines: number
  invites: number
}

export function cardsThatFit(viewportHeight: number) {
  return Math.max(1, Math.ceil(viewportHeight / MIN_ROW_HEIGHT_PX))
}

function count(value: unknown, max: number, fallback = 0) {
  return typeof value === 'number' ? Math.min(value, max) : fallback
}

export function painelShapeFrom(stored: VisitShape, cap: number): PainelShape {
  if (typeof stored.active !== 'number') {
    return {
      active: [{ summary: 1, status: 0 }],
      finished: [],
      pending: 1,
      share: 0,
      banner: BANNER.none,
      bannerLines: 0,
      invites: 0,
    }
  }
  const cards = (total: unknown, key: string) =>
    Array.from({ length: count(total, cap) }, (_, index) => ({
      summary: Math.max(1, count(stored[`${key}${index}`], MAX_LINES, 1)),
      status: count(stored[`${key}status${index}`], MAX_LINES),
    }))
  return {
    active: cards(stored.active, 'active'),
    finished: cards(stored.finished, 'finished'),
    pending: count(stored.pending, cap),
    share: count(stored.share, cap),
    banner: count(stored.banner, BANNER.clear),
    bannerLines: count(stored.bannerLines, MAX_LINES),
    invites: count(stored.invites, cap),
  }
}

export function readPainelShape(): PainelShape {
  return painelShapeFrom(readVisitShape(SCOPE), cardsThatFit(window.innerHeight))
}

function lineCount(element: Element | null | undefined) {
  if (!element) return 0
  const lineHeight = parseFloat(getComputedStyle(element).lineHeight)
  const lines = Math.round(element.getBoundingClientRect().height / lineHeight)
  return Number.isFinite(lines) ? Math.min(Math.max(lines, 1), MAX_LINES) : 1
}

export function painelMemory(
  groups: GroupWithStats[],
  invites: number,
  root: Element,
  cap: number,
): VisitShape {
  const ongoing = sortByUrgency(groups.filter((g) => g.competition_status !== 'finished'))
  const finished = groups.filter((g) => g.competition_status === 'finished')
  const banner = deadlineBanner(ongoing)
  const shape: VisitShape = {
    active: ongoing.length,
    finished: finished.length,
    pending: ongoing.slice(0, cap).filter((g) => g.pending_predictions > 0).length,
    share: root.querySelectorAll('[aria-label="Grupos encerrados"] li > button').length,
    banner: banner ? BANNER[banner.kind] : BANNER.none,
    bannerLines: lineCount(root.querySelector('[aria-label="Próximo prazo"] p')),
    invites,
  }
  const measure = (selector: string, key: string) => {
    const rows = Array.from(root.querySelectorAll(`${selector} li`)).slice(0, cap)
    rows.forEach((row, index) => {
      const [summary, status] = row.querySelectorAll('h3 ~ p')
      shape[`${key}${index}`] = lineCount(summary)
      shape[`${key}status${index}`] = lineCount(status)
    })
  }
  measure('[aria-labelledby="dashboard-groups-title"]', 'active')
  measure('[aria-label="Grupos encerrados"]', 'finished')
  return shape
}

export function useRememberPainelShape(shown: boolean, groups: GroupWithStats[]) {
  const ref = useRef<HTMLDivElement>(null)
  const { invites, loadError } = useSeasonInvites()
  const inviteCount = invites?.length ?? 0
  useEffect(() => {
    if (!shown || loadError || !ref.current) return
    writeVisitShape(
      SCOPE,
      painelMemory(groups, inviteCount, ref.current, cardsThatFit(window.innerHeight)),
    )
  }, [shown, loadError, groups, inviteCount])
  return ref
}
