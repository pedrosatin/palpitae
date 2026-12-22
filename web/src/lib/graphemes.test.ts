import { expect, it } from 'vitest'
import { capitalize } from './graphemes'

it.each([
  ['ana venceu', 'Ana venceu'],
  ['👨‍👩‍👧 família', '👨‍👩‍👧 família'],
  ['🇧🇷 bolão', '🇧🇷 bolão'],
  ['e\u0301rica', 'E\u0301rica'],
  ['', ''],
])('capitaliza %j sem quebrar o primeiro grafema', (text, expected) => {
  expect(capitalize(text)).toBe(expected)
})
