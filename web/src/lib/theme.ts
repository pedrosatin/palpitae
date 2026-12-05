export const THEME_STORAGE_KEY = 'palpitae:tema'

export type ThemePreference = 'system' | 'light' | 'dark'
export type ResolvedTheme = 'light' | 'dark'

export const THEME_PREFERENCES = ['system', 'light', 'dark'] as const

export const THEME_LABELS: Record<ThemePreference, string> = {
  system: 'Sistema',
  light: 'Claro',
  dark: 'Escuro',
}

export const THEME_COLOR = {
  light: '#0d0d0d',
  dark: '#111412',
} as const

const listeners = new Set<() => void>()
let sessionPreference: ThemePreference | null = null

function isPreference(value: string | null): value is ThemePreference {
  return value === 'system' || value === 'light' || value === 'dark'
}

/** Lê a escolha salva. Storage bloqueado ou valor inválido viram `system`. */
export function readThemePreference(): ThemePreference {
  if (sessionPreference !== null) return sessionPreference
  try {
    const stored = localStorage.getItem(THEME_STORAGE_KEY)
    if (isPreference(stored)) return stored
  } catch {}
  return 'system'
}

/** Preferência do aparelho no momento. Sem `matchMedia`, assume escuro. */
export function systemTheme(): ResolvedTheme {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return 'dark'
  return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'
}

export function resolveTheme(preference: ThemePreference = readThemePreference()): ResolvedTheme {
  return preference === 'system' ? systemTheme() : preference
}

function themeColorMetas(): NodeListOf<HTMLMetaElement> {
  return document.querySelectorAll('meta[name="theme-color"]')
}

/** Aplica `data-theme` e a meta `theme-color` a partir da preferência. */
export function applyTheme(preference: ThemePreference = readThemePreference()): ResolvedTheme {
  const resolved = resolveTheme(preference)
  const root = document.documentElement
  root.classList.add('theme-switching')
  if (preference === 'system') {
    root.removeAttribute('data-theme')
  } else {
    root.setAttribute('data-theme', preference)
  }
  for (const meta of themeColorMetas()) meta.setAttribute('content', THEME_COLOR[resolved])
  void getComputedStyle(root).color
  requestAnimationFrame(() => root.classList.remove('theme-switching'))
  return resolved
}

/** Grava a escolha (falha silenciosa) e aplica na hora. */
export function setThemePreference(preference: ThemePreference): ResolvedTheme {
  try {
    if (preference === 'system') {
      localStorage.removeItem(THEME_STORAGE_KEY)
    } else {
      localStorage.setItem(THEME_STORAGE_KEY, preference)
    }
    sessionPreference = null
  } catch {
    sessionPreference = preference
  }
  const resolved = applyTheme(preference)
  for (const listener of listeners) listener()
  return resolved
}

export function subscribeTheme(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

let mediaBound = false

/** Escuta troca do sistema e `storage` entre abas. Idempotente. */
export function bindThemeListeners(): () => void {
  if (typeof window === 'undefined' || mediaBound || typeof window.matchMedia !== 'function') {
    return () => {}
  }
  mediaBound = true

  const media = window.matchMedia('(prefers-color-scheme: light)')
  const onSystemChange = () => {
    if (readThemePreference() === 'system') {
      applyTheme('system')
      for (const listener of listeners) listener()
    }
  }
  const onStorage = (event: StorageEvent) => {
    if (event.key !== null && event.key !== THEME_STORAGE_KEY) return
    sessionPreference = null
    applyTheme(readThemePreference())
    for (const listener of listeners) listener()
  }

  if (typeof media.addEventListener === 'function') {
    media.addEventListener('change', onSystemChange)
  } else {
    media.addListener(onSystemChange)
  }
  window.addEventListener('storage', onStorage)

  return () => {
    mediaBound = false
    if (typeof media.removeEventListener === 'function') {
      media.removeEventListener('change', onSystemChange)
    } else {
      media.removeListener(onSystemChange)
    }
    window.removeEventListener('storage', onStorage)
  }
}

/**
 * Script inline do `<head>` (index.html e guias). Qualquer mudança aqui ou no
 * HTML precisa de `npm run build && npm run csp:verify` para atualizar o hash.
 */
export const THEME_BOOTSTRAP_SCRIPT = `(function(){var K='${THEME_STORAGE_KEY}',L='${THEME_COLOR.light}',D='${THEME_COLOR.dark}';var p=null;try{p=localStorage.getItem(K)}catch(e){}var root=document.documentElement;if(p==='light'||p==='dark'){root.setAttribute('data-theme',p)}else{root.removeAttribute('data-theme');p='system'}var metas=document.querySelectorAll('meta[name="theme-color"]');var media=window.matchMedia&&window.matchMedia('(prefers-color-scheme: light)');function paint(){var light=p==='light'||(p==='system'&&media&&media.matches);for(var i=0;i<metas.length;i++)metas[i].setAttribute('content',light?L:D)}paint();if(p==='system'&&media&&media.addEventListener)media.addEventListener('change',paint)})();`
