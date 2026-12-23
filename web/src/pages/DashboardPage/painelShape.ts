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
type FinishedCard = CardLines & { share: boolean }
type InviteLines = { name: number; meta: number }

export type PainelShape = {
  active: CardLines[]
  finished: FinishedCard[]
  pending: number
  passkey: boolean
  banner: number
  bannerLines: number
  invites: InviteLines[]
}

export function cardsThatFit(viewportHeight: number) {
  return Math.max(1, Math.ceil(viewportHeight / MIN_ROW_HEIGHT_PX))
}

function count(value: unknown, max: number, fallback = 0) {
  return typeof value === 'number' ? Math.min(value, max) : fallback
}

function lines(value: unknown) {
  return Math.max(1, count(value, MAX_LINES, 1))
}

function list<T>(total: unknown, cap: number, item: (index: number) => T): T[] {
  return Array.from({ length: count(total, cap) }, (_, index) => item(index))
}

function cardFrom(stored: VisitShape, key: string): CardLines {
  return {
    summary: lines(stored[key]),
    status: count(stored[`${key}status`], MAX_LINES),
  }
}

function firstVisitShape(): PainelShape {
  return {
    active: [{ summary: 1, status: 0 }],
    finished: [],
    pending: 1,
    passkey: false,
    banner: BANNER.none,
    bannerLines: 0,
    invites: [],
  }
}

export function painelShapeFrom(stored: VisitShape, cap: number): PainelShape {
  if (typeof stored.active !== 'number') return firstVisitShape()
  return {
    active: list(stored.active, cap, (index) => cardFrom(stored, `active${index}`)),
    finished: list(stored.finished, cap, (index) => ({
      ...cardFrom(stored, `finished${index}`),
      share: stored[`finished${index}share`] === true,
    })),
    pending: count(stored.pending, cap),
    passkey: stored.passkey === true,
    banner: count(stored.banner, BANNER.clear),
    bannerLines: count(stored.bannerLines, MAX_LINES),
    invites: list(stored.invites, cap, (index) => ({
      name: lines(stored[`invite${index}`]),
      meta: lines(stored[`invite${index}meta`]),
    })),
  }
}

export function readPainelShape(): PainelShape {
  return painelShapeFrom(readVisitShape(SCOPE), cardsThatFit(window.innerHeight))
}

function lineCount(element: Element | null | undefined) {
  if (!element) return 0
  const height = element.getBoundingClientRect().height
  if (height === 0) return 0
  const measured = Math.round(height / parseFloat(getComputedStyle(element).lineHeight))
  return Number.isFinite(measured) ? Math.min(Math.max(measured, 1), MAX_LINES) : 1
}

type Screen = { root: Element; cap: number; previous: VisitShape }

function measureCards(screen: Screen, selector: string, key: string, total: number) {
  const rows = screen.root.querySelectorAll(`${selector} li`)
  const shape: VisitShape = {}
  for (let index = 0; index < Math.min(total, screen.cap); index++) {
    const [summary, status] = rows[index]?.querySelectorAll('h3 ~ p') ?? []
    const card = `${key}${index}`
    const shown = lineCount(summary)
    shape[card] = shown || (screen.previous[card] ?? 1)
    shape[`${card}status`] = shown
      ? lineCount(status)
      : (screen.previous[`${card}status`] ?? 0)
  }
  return shape
}

function measureShares(screen: Screen, total: number) {
  const rows = screen.root.querySelectorAll('[aria-label="Grupos encerrados"] li')
  const shape: VisitShape = {}
  for (let index = 0; index < Math.min(total, screen.cap); index++) {
    const key = `finished${index}share`
    shape[key] = rows[index]
      ? rows[index].querySelector(':scope > button') !== null
      : (screen.previous[key] ?? false)
  }
  return shape
}

function measureInvites(screen: Screen, total: number) {
  const rows = screen.root.querySelectorAll('[aria-label="Convites da próxima temporada"] li')
  const shape: VisitShape = {}
  for (let index = 0; index < Math.min(total, screen.cap); index++) {
    const [name, meta] = rows[index]?.querySelectorAll('p') ?? []
    shape[`invite${index}`] = lineCount(name) || 1
    shape[`invite${index}meta`] = lineCount(meta) || 1
  }
  return shape
}

export function painelMemory(
  groups: GroupWithStats[],
  invites: number,
  screen: Screen,
): VisitShape {
  const ongoing = sortByUrgency(groups.filter((g) => g.competition_status !== 'finished'))
  const finished = groups.length - ongoing.length
  const banner = deadlineBanner(ongoing)
  return {
    active: ongoing.length,
    finished,
    pending: ongoing.slice(0, screen.cap).filter((g) => g.pending_predictions > 0).length,
    passkey:
      screen.root.querySelector('[aria-label="Entrar mais rápido neste aparelho"]') !== null,
    banner: banner ? BANNER[banner.kind] : BANNER.none,
    bannerLines: lineCount(screen.root.querySelector('[aria-label="Próximo prazo"] p')),
    invites,
    ...measureCards(screen, '[aria-labelledby="dashboard-groups-title"]', 'active', ongoing.length),
    ...measureCards(screen, '[aria-label="Grupos encerrados"]', 'finished', finished),
    ...measureShares(screen, finished),
    ...measureInvites(screen, invites),
  }
}

function remember(groups: GroupWithStats[], invites: number, root: Element) {
  const previous = readVisitShape(SCOPE)
  const cap = cardsThatFit(window.innerHeight)
  const shape = painelMemory(groups, invites, { root, cap, previous })
  if (JSON.stringify(shape) !== JSON.stringify(previous)) writeVisitShape(SCOPE, shape)
}

function onResizePerFrame(root: Element, run: () => void) {
  if (typeof ResizeObserver === 'undefined') return undefined
  let frame = 0
  const observer = new ResizeObserver(() => {
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(run)
  })
  for (const element of [root, ...root.querySelectorAll('section, p')]) observer.observe(element)
  return () => {
    cancelAnimationFrame(frame)
    observer.disconnect()
  }
}

export function useRememberPainelShape(shown: boolean, groups: GroupWithStats[]) {
  const ref = useRef<HTMLDivElement>(null)
  const { invites, loadError } = useSeasonInvites()
  const inviteCount = invites?.length ?? 0
  useEffect(() => {
    const root = ref.current
    if (!shown || loadError || !root) return
    const write = () => remember(groups, inviteCount, root)
    write()
    return onResizePerFrame(root, write)
  }, [shown, loadError, groups, inviteCount])
  return ref
}
