const ONE_TAP_AUTO_SELECT_DISABLED_KEY = 'palpitae:onetap-auto-select-disabled'

export function oneTapAutoSelectAllowed(): boolean {
  try {
    return localStorage.getItem(ONE_TAP_AUTO_SELECT_DISABLED_KEY) !== '1'
  } catch {
    return false
  }
}

export function suppressOneTapAutoSelect(): void {
  try {
    localStorage.setItem(ONE_TAP_AUTO_SELECT_DISABLED_KEY, '1')
  } catch {}
  void navigator.credentials?.preventSilentAccess?.().catch(() => {})
}

export function resetOneTapAutoSelect(): void {
  try {
    localStorage.removeItem(ONE_TAP_AUTO_SELECT_DISABLED_KEY)
  } catch {}
}
