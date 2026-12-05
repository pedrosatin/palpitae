import type { ReactNode } from 'react'
import { trackEvent } from '../../analytics/ga'
import type { useTheme } from '../../hooks/useTheme'
import type { BaseUiOverlays } from '../../lib/loadBaseUiOverlays'
import { THEME_LABELS, THEME_PREFERENCES, type ThemePreference } from '../../lib/theme'
import styles from './MenuGroups.module.css'

type MenuModule = BaseUiOverlays['Menu']

export function MenuSection({
  Menu,
  label,
  labelClassName,
  children,
}: {
  Menu: MenuModule
  label: string
  labelClassName?: string
  children: ReactNode
}) {
  return (
    <Menu.Group className={styles.section}>
      <Menu.GroupLabel className={`${styles.label} ${labelClassName ?? ''}`}>
        {label}
      </Menu.GroupLabel>
      {children}
    </Menu.Group>
  )
}

export function ThemeMenuGroup({
  Menu,
  theme,
  itemClassName,
  labelClassName,
}: {
  Menu: MenuModule
  theme: ReturnType<typeof useTheme>
  itemClassName?: string
  labelClassName?: string
}) {
  function handleChange(next: ThemePreference) {
    if (next === theme.preference) return
    trackEvent('click_header_tema', { theme: next })
    theme.setPreference(next)
  }

  return (
    <Menu.Group className={styles.theme}>
      <Menu.GroupLabel className={`${styles.label} ${labelClassName ?? ''}`}>Tema</Menu.GroupLabel>
      <Menu.RadioGroup
        value={theme.preference}
        onValueChange={(value) => handleChange(value as ThemePreference)}
      >
        {THEME_PREFERENCES.map((option) => (
          <Menu.RadioItem
            key={option}
            value={option}
            label={THEME_LABELS[option]}
            className={`${itemClassName} ${styles.option}`}
            closeOnClick
          >
            {THEME_LABELS[option]}
          </Menu.RadioItem>
        ))}
      </Menu.RadioGroup>
    </Menu.Group>
  )
}
