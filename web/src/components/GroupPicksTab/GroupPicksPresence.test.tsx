import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { MatchPickers } from './GroupPicksPresence'

vi.mock('../../analytics/ga', () => ({ trackEvent: vi.fn() }))

function renderPickers(displays: string[]) {
  render(
    <MatchPickers
      pickers={displays.map((display, index) => ({ user_id: `u${index}`, display }))}
      memberCount={50}
      selfUserId="u0"
      showInitials
    />,
  )
}

describe('MatchPickers', () => {
  it('usa a primeira e a última palavra sem o sufixo do nome', () => {
    renderPickers(['Christopher Alexander Montgomery III', 'João Pedro de Souza Filho'])

    expect(screen.getByText('CM')).toHaveAttribute('title', 'Christopher Alexander Montgomery III')
    expect(screen.getByText('JS')).toHaveAttribute('title', 'João Pedro de Souza Filho')
  })

  it('mantém inteiro o emoji com ZWJ no começo do nome', () => {
    renderPickers(['👨‍👩‍👧‍👦 Família Souza', '🏳️‍🌈 Alex', '🇧🇷 Zé'])

    expect(screen.getByTitle('👨‍👩‍👧‍👦 Família Souza')).toHaveTextContent(/^👨‍👩‍👧‍👦S$/u)
    expect(screen.getByTitle('🏳️‍🌈 Alex')).toHaveTextContent(/^🏳️‍🌈A$/u)
    expect(screen.getByTitle('🇧🇷 Zé')).toHaveTextContent(/^🇧🇷Z$/u)
  })
})
