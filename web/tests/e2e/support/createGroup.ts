import { expect, type Locator } from '@playwright/test'

export async function openGroupRules(dialog: Locator) {
  const toggle = dialog.getByRole('button', { name: /^Regras do grupo/ })
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-expanded', 'true')
}
