import { useEffect, useState } from 'react'

export type BaseUiOverlays = typeof import('./base-ui-overlays')

let loaded: BaseUiOverlays | null = null
let pending: Promise<BaseUiOverlays> | null = null

export function getBaseUiOverlays() {
  return loaded
}

export function loadBaseUiOverlays() {
  if (loaded) return Promise.resolve(loaded)
  if (!pending) {
    pending = import('./base-ui-overlays')
      .then((mod) => {
        loaded = mod
        return mod
      })
      .catch((error) => {
        pending = null
        throw error
      })
  }
  return pending
}

export function resetBaseUiOverlaysForTest() {
  loaded = null
  pending = null
}

export function useBaseUiOverlays(shouldLoad: boolean) {
  const [overlays, setOverlays] = useState<BaseUiOverlays | null>(() => (shouldLoad ? loaded : null))

  if (shouldLoad && !overlays && loaded) {
    setOverlays(loaded)
  }

  useEffect(() => {
    if (!shouldLoad || overlays) return
    let active = true
    void loadBaseUiOverlays().then((mod) => {
      if (active) setOverlays(mod)
    })
    return () => {
      active = false
    }
  }, [shouldLoad, overlays])

  return overlays
}
