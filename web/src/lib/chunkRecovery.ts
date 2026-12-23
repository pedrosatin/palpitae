import { lazy, type ComponentType } from 'react'

const RELOAD_KEY = 'palpitae:recarga-por-chunk'
const RELOAD_GUARD_MS = 60_000
const RELOAD_STALL_MS = 5_000
const LEAVE_GRACE_MS = 10_000

const reloadWindow = () => window.location.reload()

let reload = reloadWindow
let reloading = false
let holds = 0
let stalled: Array<() => void> = []
let stallTimer: ReturnType<typeof setTimeout> | undefined
let leaving = false
let reloadDeferred = false
let leaveTimer: ReturnType<typeof setTimeout> | undefined

function lastReloadAt() {
  try {
    const stored = Number(sessionStorage.getItem(RELOAD_KEY))
    return stored > 0 ? stored : null
  } catch {
    return null
  }
}

function markReload() {
  try {
    sessionStorage.setItem(RELOAD_KEY, String(Date.now()))
    return true
  } catch {
    return false
  }
}

function giveUpReload() {
  reloading = false
  stallTimer = undefined
  const waiting = stalled
  stalled = []
  for (const fail of waiting) fail()
}

function startReload() {
  reloading = true
  clearTimeout(stallTimer)
  stallTimer = setTimeout(giveUpReload, RELOAD_STALL_MS)
  reload()
}

function noteLeaving() {
  leaving = true
  clearTimeout(leaveTimer)
  leaveTimer = setTimeout(stayedHere, LEAVE_GRACE_MS)
}

function stayedHere() {
  leaving = false
  if (!reloadDeferred) return
  reloadDeferred = false
  if (holds === 0 && markReload()) startReload()
  else giveUpReload()
}

function deferReload() {
  reloading = true
  reloadDeferred = true
}

export function holdAutoReload() {
  holds += 1
  let released = false
  return () => {
    if (released) return
    released = true
    holds -= 1
  }
}

export function hasUnsavedWork() {
  return holds > 0
}

export function reloadPage() {
  reloadDeferred = false
  markReload()
  startReload()
}

export function recoverFromMissingChunk() {
  if (reloading) return true
  if (holds > 0) return false
  const last = lastReloadAt()
  if (last !== null && Date.now() - last < RELOAD_GUARD_MS) return false
  if (!leaving && !markReload()) return false
  if (leaving) deferReload()
  else startReload()
  return true
}

export function stallWhileReloading<T>(error: unknown): Promise<T> {
  if (!recoverFromMissingChunk()) return Promise.reject(error)
  return new Promise<T>((_, reject) => {
    stalled.push(() => reject(error))
  })
}

export function lazyWithReload<P extends object>(
  load: () => Promise<{ default: ComponentType<P> }>,
) {
  return lazy(() => load().catch(stallWhileReloading<{ default: ComponentType<P> }>))
}

export function installChunkRecovery() {
  window.addEventListener('beforeunload', noteLeaving)
  window.addEventListener('vite:preloadError', () => {
    recoverFromMissingChunk()
  })
}

export function resetChunkRecoveryForTest({
  reload: next = reloadWindow,
  recentReload = false,
} = {}) {
  reload = next
  reloading = false
  holds = 0
  stalled = []
  clearTimeout(stallTimer)
  stallTimer = undefined
  leaving = false
  reloadDeferred = false
  clearTimeout(leaveTimer)
  try {
    if (recentReload) sessionStorage.setItem(RELOAD_KEY, String(Date.now()))
    else sessionStorage.removeItem(RELOAD_KEY)
  } catch {
    return
  }
}
