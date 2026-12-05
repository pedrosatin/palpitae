import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  THEME_BOOTSTRAP_SCRIPT,
  THEME_COLOR,
  THEME_STORAGE_KEY,
  applyTheme,
  readThemePreference,
  resolveTheme,
  setThemePreference,
  systemTheme,
} from './theme'

function mockMatchMedia(light: boolean) {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    configurable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: light && query.includes('prefers-color-scheme: light'),
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  })
}

describe('theme', () => {
  beforeEach(() => {
    localStorage.clear()
    document.documentElement.removeAttribute('data-theme')
    let meta = document.querySelector('meta[name="theme-color"]')
    if (!meta) {
      meta = document.createElement('meta')
      meta.setAttribute('name', 'theme-color')
      document.head.appendChild(meta)
    }
    meta.setAttribute('content', '#0d0d0d')
    mockMatchMedia(false)
  })

  afterEach(() => {
    document.documentElement.removeAttribute('data-theme')
  })

  it('trata ausência e valor inválido como sistema', () => {
    expect(readThemePreference()).toBe('system')
    localStorage.setItem(THEME_STORAGE_KEY, 'neon')
    expect(readThemePreference()).toBe('system')
  })

  it('resolve claro e escuro salvos sem consultar o sistema', () => {
    mockMatchMedia(true)
    expect(resolveTheme('dark')).toBe('dark')
    expect(resolveTheme('light')).toBe('light')
  })

  it('no modo sistema segue prefers-color-scheme', () => {
    mockMatchMedia(true)
    expect(systemTheme()).toBe('light')
    expect(resolveTheme('system')).toBe('light')
    mockMatchMedia(false)
    expect(systemTheme()).toBe('dark')
    expect(resolveTheme('system')).toBe('dark')
  })

  it('aplica data-theme só quando a escolha é explícita', () => {
    mockMatchMedia(true)
    expect(applyTheme('system')).toBe('light')
    expect(document.documentElement.hasAttribute('data-theme')).toBe(false)
    expect(document.querySelector('meta[name="theme-color"]')?.getAttribute('content')).toBe(
      THEME_COLOR.light,
    )

    expect(applyTheme('dark')).toBe('dark')
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark')
    expect(document.querySelector('meta[name="theme-color"]')?.getAttribute('content')).toBe(
      THEME_COLOR.dark,
    )

    expect(applyTheme('light')).toBe('light')
    expect(document.documentElement.getAttribute('data-theme')).toBe('light')
  })

  it('suspende as transições só até o próximo quadro', () => {
    const frames: FrameRequestCallback[] = []
    const spy = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((frame) => {
      frames.push(frame)
      return frames.length
    })

    applyTheme('light')
    expect(document.documentElement.classList.contains('theme-switching')).toBe(true)
    for (const frame of frames) frame(0)
    expect(document.documentElement.classList.contains('theme-switching')).toBe(false)

    spy.mockRestore()
  })

  it('o bootstrap atualiza a meta quando o sistema muda sem escolha salva', () => {
    const listeners: (() => void)[] = []
    const media = {
      matches: false,
      addEventListener: (_: string, listener: () => void) => listeners.push(listener),
    }
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      configurable: true,
      value: () => media,
    })
    const meta = () => document.querySelector('meta[name="theme-color"]')?.getAttribute('content')

    new Function(THEME_BOOTSTRAP_SCRIPT)()
    expect(meta()).toBe(THEME_COLOR.dark)
    media.matches = true
    for (const listener of listeners) listener()
    expect(meta()).toBe(THEME_COLOR.light)
  })

  it('persiste claro e escuro e limpa a chave no sistema', () => {
    setThemePreference('light')
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('light')
    setThemePreference('dark')
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark')
    setThemePreference('system')
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBeNull()
  })

  it('com storage indisponível ainda aplica o tema na sessão', () => {
    const proto = Storage.prototype
    const spy = vi.spyOn(proto, 'setItem').mockImplementation(() => {
      throw new DOMException('Denied', 'QuotaExceededError')
    })
    const getSpy = vi.spyOn(proto, 'getItem').mockImplementation(() => {
      throw new DOMException('Denied', 'SecurityError')
    })
    const removeSpy = vi.spyOn(proto, 'removeItem').mockImplementation(() => {
      throw new DOMException('Denied', 'SecurityError')
    })

    expect(readThemePreference()).toBe('system')
    expect(setThemePreference('light')).toBe('light')
    expect(document.documentElement.getAttribute('data-theme')).toBe('light')
    expect(readThemePreference()).toBe('light')
    setThemePreference('system')
    expect(readThemePreference()).toBe('system')
    expect(document.documentElement.hasAttribute('data-theme')).toBe(false)

    spy.mockRestore()
    getSpy.mockRestore()
    removeSpy.mockRestore()
    setThemePreference('system')
  })

  it('expõe o bootstrap com a chave e as cores da meta', () => {
    expect(THEME_BOOTSTRAP_SCRIPT).toContain(THEME_STORAGE_KEY)
    expect(THEME_BOOTSTRAP_SCRIPT).toContain(THEME_COLOR.light)
    expect(THEME_BOOTSTRAP_SCRIPT).toContain(THEME_COLOR.dark)
    expect(THEME_BOOTSTRAP_SCRIPT).toContain("data-theme")
    expect(THEME_BOOTSTRAP_SCRIPT).toContain('prefers-color-scheme: light')
  })
})
