import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  loadBaseUiOverlays,
  resetBaseUiOverlaysForTest,
  type BaseUiOverlays,
} from '../../lib/loadBaseUiOverlays'
import { resetChunkRecoveryForTest } from '../../lib/chunkRecovery'
import { watchUnhandledRejections } from '../../test-utils'
import LazyMenu from './LazyMenu'

function renderMenu() {
  return render(
    <LazyMenu
      triggerAriaLabel="Opções"
      triggerChildren="⋯"
      renderItems={(Menu) => <Menu.Item>Editar</Menu.Item>}
    />,
  )
}

function stalledThenReal() {
  let fail: (error: Error) => void = () => {}
  const importer = vi
    .fn<() => Promise<BaseUiOverlays>>()
    .mockImplementationOnce(
      () =>
        new Promise((_, reject) => {
          fail = reject
        }),
    )
    .mockImplementation(() => import('../../lib/base-ui-overlays'))
  return { importer, fail: (error: Error) => fail(error) }
}

describe('LazyMenu sem o chunk do Base UI', () => {
  const reload = vi.fn()

  beforeEach(() => {
    reload.mockClear()
    resetChunkRecoveryForTest({ reload, recentReload: true })
  })

  afterEach(async () => {
    resetChunkRecoveryForTest()
    resetBaseUiOverlaysForTest()
    await loadBaseUiOverlays()
  })

  it('na primeira falha recarrega a página e mantém o gatilho ocupado', async () => {
    const settle = watchUnhandledRejections()
    resetChunkRecoveryForTest({ reload })
    const { importer, fail } = stalledThenReal()
    resetBaseUiOverlaysForTest({ importer })
    const user = userEvent.setup()
    renderMenu()
    const trigger = screen.getByRole('button', { name: 'Opções' })

    await user.click(trigger)
    fail(new Error('chunk 404'))
    await waitFor(() => expect(reload).toHaveBeenCalledOnce())
    expect(trigger).toHaveAttribute('aria-busy', 'true')
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(await settle()).toEqual([])
  })

  it('se já recarregou há pouco, avisa com foco em Tentar de novo, que abre o menu', async () => {
    const settle = watchUnhandledRejections()
    const { importer, fail } = stalledThenReal()
    resetBaseUiOverlaysForTest({ importer })
    const user = userEvent.setup()
    renderMenu()
    const trigger = screen.getByRole('button', { name: 'Opções' })

    await user.click(trigger)
    expect(trigger).toHaveAttribute('aria-busy', 'true')
    fail(new Error('chunk 404'))

    const notice = await screen.findByRole('alertdialog', { name: 'Não foi possível abrir agora.' })
    const retry = within(notice).getByRole('button', { name: 'Tentar de novo' })
    await waitFor(() => expect(retry).toHaveFocus())
    expect(trigger).not.toHaveAttribute('aria-busy')
    expect(reload).not.toHaveBeenCalled()

    await user.click(retry)
    const item = await screen.findByRole('menuitem', { name: 'Editar' })
    await waitFor(() => expect(item).toHaveFocus())
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(importer).toHaveBeenCalledTimes(2)
    expect(await settle()).toEqual([])
  })

  it('se Tentar de novo também falha, recarrega a página', async () => {
    const settle = watchUnhandledRejections()
    const importer = vi.fn(() => Promise.reject<BaseUiOverlays>(new Error('chunk 404')))
    resetBaseUiOverlaysForTest({ importer })
    const user = userEvent.setup()
    renderMenu()

    await user.click(screen.getByRole('button', { name: 'Opções' }))
    const notice = await screen.findByRole('alertdialog')
    await user.click(within(notice).getByRole('button', { name: 'Tentar de novo' }))
    await waitFor(() => expect(reload).toHaveBeenCalledOnce())
    expect(await settle()).toEqual([])
  })

  it('com falha no Enter, Fechar tira o aviso e devolve o foco ao gatilho', async () => {
    const settle = watchUnhandledRejections()
    const { importer, fail } = stalledThenReal()
    resetBaseUiOverlaysForTest({ importer })
    const user = userEvent.setup()
    renderMenu()
    const trigger = screen.getByRole('button', { name: 'Opções' })

    trigger.focus()
    await user.keyboard('{Enter}')
    expect(trigger).toHaveAttribute('aria-busy', 'true')
    fail(new Error('chunk 404'))

    const notice = await screen.findByRole('alertdialog')
    await user.click(within(notice).getByRole('button', { name: 'Fechar' }))
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Opções' })).toHaveFocus())
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
    expect(await settle()).toEqual([])
  })

  it('falha no carregamento antecipado do foco não mostra aviso', async () => {
    const settle = watchUnhandledRejections()
    const { importer, fail } = stalledThenReal()
    resetBaseUiOverlaysForTest({ importer })
    renderMenu()
    const trigger = screen.getByRole('button', { name: 'Opções' })

    trigger.focus()
    fail(new Error('chunk 404'))
    await waitFor(() => expect(importer).toHaveBeenCalledOnce())
    expect(await settle()).toEqual([])
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(trigger).toHaveFocus()
  })
})
