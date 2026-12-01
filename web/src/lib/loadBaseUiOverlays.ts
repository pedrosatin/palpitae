import { useCallback, useEffect, useState } from 'react'

export type BaseUiOverlays = typeof import('./base-ui-overlays')

const importBaseUiOverlays = (): Promise<BaseUiOverlays> => import('./base-ui-overlays')
const reloadWindow = () => window.location.reload()

let importOverlays = importBaseUiOverlays
let reloadPage = reloadWindow
let loaded: BaseUiOverlays | null = null
let pending: Promise<BaseUiOverlays> | null = null

export function getBaseUiOverlays() {
  return loaded
}

export function loadBaseUiOverlays() {
  if (loaded) return Promise.resolve(loaded)
  if (!pending) {
    pending = importOverlays()
      .then((mod) => {
        loaded = mod
        return mod
      })
      .catch((error: unknown) => {
        pending = null
        throw error
      })
  }
  return pending
}

export function resetBaseUiOverlaysForTest({
  importer = importBaseUiOverlays,
  reload = reloadWindow,
} = {}) {
  importOverlays = importer
  reloadPage = reload
  loaded = null
  pending = null
}

export function useBaseUiOverlays(shouldLoad: boolean) {
  const [overlays, setOverlays] = useState<BaseUiOverlays | null>(() => (shouldLoad ? loaded : null))
  const [failed, setFailed] = useState(false)

  if (shouldLoad && !overlays && loaded) {
    setOverlays(loaded)
  }
  if (!shouldLoad && failed) {
    setFailed(false)
  }

  useEffect(() => {
    if (!shouldLoad || overlays || failed) return
    let active = true
    loadBaseUiOverlays().then(
      (mod) => {
        if (active) setOverlays(mod)
      },
      () => {
        if (active) setFailed(true)
      },
    )
    return () => {
      active = false
    }
  }, [shouldLoad, overlays, failed])

  const retry = useCallback(() => {
    setFailed(false)
    loadBaseUiOverlays().catch(() => reloadPage())
  }, [])
  const ready = overlays ?? (shouldLoad ? loaded : null)

  return { overlays: ready, loading: shouldLoad && !ready && !failed, failed, retry }
}
