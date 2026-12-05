import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import TeamCrest from './TeamCrest'

describe('TeamCrest', () => {
  it('troca a imagem que falha pela sigla', () => {
    render(<TeamCrest src="/escudo.png" shortName="SHW" />)

    fireEvent.error(screen.getByRole('img', { name: 'SHW' }))

    expect(screen.queryByRole('img')).toBeNull()
    expect(screen.getByText('SHW').getAttribute('aria-hidden')).toBe('true')
  })

  it('mostra a sigla quando não há escudo', () => {
    render(<TeamCrest shortName="SHW" size="sm" />)

    expect(screen.queryByRole('img')).toBeNull()
    expect(screen.getByText('SHW')).toBeTruthy()
  })

  it('tenta de novo quando o endereço do escudo muda', () => {
    const { rerender } = render(<TeamCrest src="/escudo.png" shortName="SHW" />)
    fireEvent.error(screen.getByRole('img', { name: 'SHW' }))

    rerender(<TeamCrest src="/outro.png" shortName="SHW" />)

    expect(screen.getByRole('img', { name: 'SHW' }).getAttribute('src')).toBe('/outro.png')
  })
})
