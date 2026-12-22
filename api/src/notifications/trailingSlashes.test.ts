import { expect, it } from 'vitest'
import { withoutTrailingSlashes } from './trailingSlashes'

it.each([
  ['https://api.palpitae.com.br', 'https://api.palpitae.com.br'],
  ['https://api.palpitae.com.br/', 'https://api.palpitae.com.br'],
  ['https://api.palpitae.com.br///', 'https://api.palpitae.com.br'],
  ['https://api.palpitae.com.br/v1//', 'https://api.palpitae.com.br/v1'],
  ['///', ''],
  ['', ''],
])('tira as barras do fim de %j', (url, expected) => {
  expect(withoutTrailingSlashes(url)).toBe(expected)
})
