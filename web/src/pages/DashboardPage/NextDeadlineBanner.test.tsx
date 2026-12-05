import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import NextDeadlineBanner from './NextDeadlineBanner'

const nowMs = Date.parse('2026-12-05T16:00:00Z')

describe('NextDeadlineBanner', () => {
  it('mostra o primeiro fechamento e leva à rodada correspondente', () => {
    render(
      <MemoryRouter>
        <NextDeadlineBanner
          nowMs={nowMs}
          banner={{
            kind: 'pending',
            groupId: 'resenha',
            groupName: 'Resenha',
            totalPending: 8,
            groupsWithPending: 2,
            match: {
              match_id: 'm1',
              start_time: '2026-12-06T01:00:00Z',
              round: '19',
              round_label: 'Rodada 19',
              home_team: 'Flamengo',
              away_team: 'Palmeiras',
            },
          }}
        />
      </MemoryRouter>,
    )

    expect(screen.getByRole('heading', { name: 'Faltam 8 palpites' })).toBeInTheDocument()
    expect(screen.getByText('Flamengo × Palmeiras')).toBeInTheDocument()
    expect(screen.getByText('hoje às 22:00')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Palpitar agora' })).toHaveAttribute(
      'href',
      '/grupos/resenha?rodada=19',
    )
  })

  it('mostra o estado sem pendências mesmo quando não há uma rodada marcada', () => {
    render(<NextDeadlineBanner nowMs={nowMs} banner={null} />)

    expect(screen.getByRole('heading', { name: 'Tudo palpitado' })).toBeInTheDocument()
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
  })
})
