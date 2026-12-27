import { screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'
import { demoData } from '../../tests/e2e/support/demoData'
import { standingsDraftShareUrl } from '../lib/standingsDraftShare'
import { renderWithQuery } from '../test-utils'
import SharedSimulationPage from './SharedSimulationPage'

function renderSimulation(path: string, signedIn?: boolean) {
  renderWithQuery(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route
          path="/simulacao/:competitionId"
          element={<SharedSimulationPage signedIn={signedIn} />}
        />
      </Routes>
    </MemoryRouter>,
  )
}

afterEach(() => {
  sessionStorage.clear()
  vi.unstubAllGlobals()
})

it('pede login antes de carregar os dados da competição', () => {
  const requests = vi.fn()
  vi.stubGlobal('fetch', requests)
  renderSimulation('/simulacao/demo')
  expect(screen.getByRole('button', { name: 'Entrar com Google' })).toBeVisible()
  expect(requests).not.toHaveBeenCalled()
})

it('oferece saída no link inválido para visitante e para quem está logado', () => {
  renderSimulation('/simulacao/invalido%20com%20espaco')
  expect(screen.getByText('Link da simulação inválido.')).toBeVisible()
  expect(screen.getByRole('link', { name: 'Ir para o início' })).toHaveAttribute('href', '/')

  renderSimulation('/simulacao/invalido%20com%20espaco', true)
  expect(screen.getByRole('link', { name: '← Meus grupos' })).toHaveAttribute('href', '/')
})

it('recupera a simulação que aguardava login sem enviar o fragmento', async () => {
  const data = demoData()
  const pathname = `/simulacao/${data.competition.id}`
  const storageKey = `palpitae:simulacao:${pathname}`
  const url = standingsDraftShareUrl(
    window.location.origin,
    { competitionId: data.competition.id },
    '19',
    [],
  )
  sessionStorage.setItem(storageKey, new URL(url).hash)
  const requests = vi.fn().mockResolvedValue({
    ok: true,
    json: async () => ({ matches: data.rounds.flat(), default_round: '20' }),
  })
  vi.stubGlobal('fetch', requests)
  renderSimulation(pathname, true)
  expect(await screen.findByRole('region', { name: 'Rodada 19' })).toBeVisible()
  expect(sessionStorage.getItem(storageKey)).toBe('')
  expect(requests).toHaveBeenCalledTimes(1)
  expect(new URL(String(requests.mock.calls[0][0]), url).hash).toBe('')
})

it('não reaplica o fragmento restaurado após navegar para outra competição sem fragmento', async () => {
  const data = demoData()
  const pathname = `/simulacao/${data.competition.id}`
  const storageKey = `palpitae:simulacao:${pathname}`
  const url = standingsDraftShareUrl(
    window.location.origin,
    { competitionId: data.competition.id },
    '19',
    [],
  )
  sessionStorage.setItem(storageKey, new URL(url).hash)
  const requests = vi.fn().mockResolvedValue({
    ok: true,
    json: async () => ({ matches: data.rounds.flat(), default_round: '20' }),
  })
  vi.stubGlobal('fetch', requests)

  const { MemoryRouter, Route, Routes, useNavigate } = await import('react-router-dom')
  const { default: SharedSimulationPage } = await import('./SharedSimulationPage')
  function NavButton() {
    const navigate = useNavigate()
    return (
      <button type="button" onClick={() => { void navigate('/simulacao/outro-campeonato') }}>
        Outra simulação
      </button>
    )
  }

  const { default: userEvent } = await import('@testing-library/user-event')
  const { renderWithQuery } = await import('../test-utils')
  renderWithQuery(
    <MemoryRouter initialEntries={[pathname]}>
      <NavButton />
      <Routes>
        <Route path="/simulacao/:competitionId" element={<SharedSimulationPage signedIn />} />
      </Routes>
    </MemoryRouter>,
  )

  expect(await screen.findByRole('region', { name: 'Rodada 19' })).toBeVisible()
  await userEvent.click(screen.getByRole('button', { name: 'Outra simulação' }))

  expect(await screen.findByRole('region', { name: 'Rodada 20' })).toBeVisible()
})
