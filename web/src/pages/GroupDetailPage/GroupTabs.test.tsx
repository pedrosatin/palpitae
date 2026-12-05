import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'
import GroupTabs from './GroupTabs'
import type { Tab } from './types'

const tabHref = (tab: Tab) => `?tab=${tab}`

it('mostra até quatro abas na ordem do grupo', () => {
  render(<GroupTabs activeTab="predictions" showStandings tabHref={tabHref} onTabClick={vi.fn()} />)
  expect(screen.getAllByRole('link').map((link) => link.textContent)).toEqual([
    'Palpitar',
    'Ranking',
    'Grupo',
    'Tabela',
  ])
  expect(screen.getByRole('link', { name: 'Palpitar' })).toHaveAttribute('aria-current', 'page')
})

it('omite Tabela quando o campeonato não tem classificação', async () => {
  const onTabClick = vi.fn((event: React.MouseEvent) => event.preventDefault())
  render(
    <GroupTabs
      activeTab="members"
      showStandings={false}
      tabHref={tabHref}
      onTabClick={onTabClick}
    />,
  )
  expect(screen.getAllByRole('link')).toHaveLength(3)
  expect(screen.queryByRole('link', { current: 'page' })).not.toBeInTheDocument()
  const ranking = screen.getByRole('link', { name: 'Ranking' })
  expect(ranking).toHaveAttribute('href', '?tab=leaderboard')
  await userEvent.click(ranking)
  expect(onTabClick).toHaveBeenCalledWith(expect.anything(), 'leaderboard')
})
