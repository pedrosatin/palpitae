import { describe, expect, it } from 'vitest'
import tokens from '../styles/variables.css?raw'
import { ASH, BORDER, INK } from './shareCardParts'

const darkToken = (name: string) => tokens.match(new RegExp(`--${name}: (#[0-9a-f]{6});`))?.[1]

describe('paleta do cartão de compartilhar', () => {
  it('usa as cores dos tokens do tema escuro', () => {
    expect(INK).toBe(darkToken('color-bar'))
    expect(ASH).toBe(darkToken('color-text-secondary'))
    expect(BORDER).toBe(darkToken('color-border'))
  })
})
