import { lazy, type ComponentType } from 'react'

const RELOAD_KEY = 'palpitae:recarga-por-chunk'
const RELOAD_GUARD_MS = 60_000

const reloadWindow = () => window.location.reload()

let reload = reloadWindow
let reloading = false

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

export function reloadPage() {
  markReload()
  reloading = true
  reload()
}

export function recoverFromMissingChunk() {
  if (reloading) return true
  const last = lastReloadAt()
  if (last !== null && Date.now() - last < RELOAD_GUARD_MS) return false
  if (!markReload()) return false
  reloading = true
  reload()
  return true
}

export function stallWhileReloading<T>(error: unknown): Promise<T> {
  if (recoverFromMissingChunk()) return new Promise<T>(() => {})
  return Promise.reject(error)
}

export function lazyWithReload<P extends object>(
  load: () => Promise<{ default: ComponentType<P> }>,
) {
  return lazy(() => load().catch(stallWhileReloading<{ default: ComponentType<P> }>))
}

export function installChunkRecovery() {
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
  try {
    if (recentReload) sessionStorage.setItem(RELOAD_KEY, String(Date.now()))
    else sessionStorage.removeItem(RELOAD_KEY)
  } catch {
    return
  }
}
