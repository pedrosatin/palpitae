import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  loadBaseUiOverlays,
  resetBaseUiOverlaysForTest,
  type BaseUiOverlays,
} from '../../lib/loadBaseUiOverlays'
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
  afterEach(async () => {
    resetBaseUiOverlaysForTest()
    await loadBaseUiOverlays()
  })

  it('marca o gatilho como ocupado até o chunk falhar, e o clique seguinte abre o menu', async () => {
    const settle = watchUnhandledRejections()
    const { importer, fail } = stalledThenReal()
    resetBaseUiOverlaysForTest({ importer })
    const user = userEvent.setup()
    renderMenu()
    const trigger = screen.getByRole('button', { name: 'Opções' })
    expect(trigger).not.toHaveAttribute('aria-busy')

    await user.click(trigger)
    expect(trigger).toHaveAttribute('aria-busy', 'true')

    fail(new Error('chunk 404'))
    await waitFor(() => expect(trigger).not.toHaveAttribute('aria-busy'))
    expect(trigger).toBeEnabled()
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()

    await user.click(trigger)
    expect(await screen.findByRole('menuitem', { name: 'Editar' })).toBeInTheDocument()
    expect(importer).toHaveBeenCalledTimes(2)
    expect(await settle()).toEqual([])
  })

  it('com falha no Enter, o Enter seguinte abre o menu sem rejeição solta', async () => {
    const settle = watchUnhandledRejections()
    const { importer, fail } = stalledThenReal()
    resetBaseUiOverlaysForTest({ importer })
    const user = userEvent.setup()
    renderMenu()
    const trigger = screen.getByRole('button', { name: 'Opções' })

    trigger.focus()
    expect(trigger).not.toHaveAttribute('aria-busy')
    await user.keyboard('{Enter}')
    expect(trigger).toHaveAttribute('aria-busy', 'true')

    fail(new Error('chunk 404'))
    await waitFor(() => expect(trigger).not.toHaveAttribute('aria-busy'))
    expect(trigger).toHaveFocus()

    await user.keyboard('{Enter}')
    const item = await screen.findByRole('menuitem', { name: 'Editar' })
    await waitFor(() => expect(item).toHaveFocus())
    expect(importer).toHaveBeenCalledTimes(2)
    expect(await settle()).toEqual([])
  })
})
