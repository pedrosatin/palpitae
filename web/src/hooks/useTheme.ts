import { useEffect, useState, useSyncExternalStore } from 'react'
import {
  applyTheme,
  bindThemeListeners,
  readThemePreference,
  resolveTheme,
  setThemePreference,
  subscribeTheme,
  type ResolvedTheme,
  type ThemePreference,
} from '../lib/theme'

function subscribe(onStoreChange: () => void) {
  return subscribeTheme(onStoreChange)
}

function getPreferenceSnapshot(): ThemePreference {
  return readThemePreference()
}

function getResolvedSnapshot(): ResolvedTheme {
  return resolveTheme(readThemePreference())
}

/** Preferência salva (sistema/claro/escuro) e tema resolvido no aparelho. */
export function useTheme() {
  const preference = useSyncExternalStore(subscribe, getPreferenceSnapshot, () => 'system')
  const resolved = useSyncExternalStore(subscribe, getResolvedSnapshot, () => 'dark')
  const [ready, setReady] = useState(false)

  useEffect(() => {
    applyTheme(readThemePreference())
    const unbind = bindThemeListeners()
    setReady(true)
    return unbind
  }, [])

  return {
    preference,
    resolved,
    ready,
    setPreference: setThemePreference,
  }
}
