import { render as renderBase, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactElement } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { describe, it, expect, vi } from 'vitest'
import { getBaseUiOverlays, resetBaseUiOverlaysForTest } from '../../lib/loadBaseUiOverlays'
import { setThemePreference } from '../../lib/theme'
import { GroupHeader, GroupTestingNotice } from './GroupHeader'

function render(ui: ReactElement) {
  return renderBase(ui, { wrapper: MemoryRouter })
}

describe('GroupHeader', () => {
  const defaultGroup = {
    name: 'My Group',
    competition_id: 'comp1',
    competition_name: 'Competition One',
    member_count: 42,
    user_position: 3,
    user_points: 120,
  }

  const defaultProps = {
    group: defaultGroup,
    isAdmin: false,
    onOpenRename: vi.fn(),
    onDeleteGroup: vi.fn(),
    deleting: false,
    onLeaveGroup: vi.fn(),
    leaving: false,
  }

  it('mostra o nome completo, o resumo e o link para o painel', () => {
    render(<GroupHeader {...defaultProps} />)
    expect(screen.getByRole('heading', { name: 'My Group' })).toHaveAttribute('title', 'My Group')
    expect(screen.getByText('#3, 120 pts, Competition One')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Palpitaê: voltar aos grupos' })).toHaveAttribute(
      'href',
      '/',
    )
  })

  it('mostra os pedidos no menu e aponta para Membros', async () => {
    render(
      <GroupHeader
        {...defaultProps}
        isAdmin
        pendingCount={2}
        membersHref="?tab=members"
        membersActive
      />,
    )
    await userEvent.click(screen.getByRole('button', { name: /2 pedidos pendentes/ }))
    expect(
      await screen.findByRole('menuitem', { name: 'Membros, 2 pedidos pendentes' }),
    ).toHaveAttribute('aria-current', 'page')
    expect(screen.getAllByText('My Group')).toHaveLength(2)
  })

  it('trata posição e campeonato ausentes', () => {
    render(
      <GroupHeader
        {...defaultProps}
        group={{ ...defaultGroup, competition_name: null, user_position: null }}
      />,
    )
    expect(screen.getByText('120 pts')).toBeInTheDocument()
    expect(screen.queryByText(/comp1/)).not.toBeInTheDocument()
  })

  it('mostra aviso em teste quando a competição antecipada está sinalizada', () => {
    render(<GroupTestingNotice group={{ ...defaultGroup, competition_testing_notice: true }} />)
    expect(
      screen.getByText(
        /Esta competição está em teste\. O piloto e a pontuação ainda estão sendo conferidos\./,
      ),
    ).toBeInTheDocument()
  })

  it('omite o aviso em competição validada ou estreante sem marcador', () => {
    const { rerender } = render(
      <GroupTestingNotice group={{ ...defaultGroup, competition_testing_notice: false }} />,
    )
    expect(screen.queryByText(/está em teste/)).not.toBeInTheDocument()

    rerender(<GroupTestingNotice group={{ ...defaultGroup }} />)
    expect(screen.queryByText(/está em teste/)).not.toBeInTheDocument()
  })

  describe('GroupMenu - Non-Admin', () => {
    it('shows only leave group option', async () => {
      const user = userEvent.setup({ delay: null })
      render(<GroupHeader {...defaultProps} />)

      const menuBtn = screen.getByRole('button', { name: 'Opções do grupo' })
      await user.click(menuBtn)

      const leaveBtn = await screen.findByRole('menuitem', { name: 'Sair do grupo' })
      expect(leaveBtn).toBeInTheDocument()

      expect(
        screen.queryByRole('menuitem', { name: 'Configurações do grupo' }),
      ).not.toBeInTheDocument()
      expect(screen.queryByRole('menuitem', { name: 'Excluir grupo' })).not.toBeInTheDocument()
    })

    it('calls onLeaveGroup when clicking leave group', async () => {
      const user = userEvent.setup({ delay: null })
      const onLeaveGroup = vi.fn()
      render(<GroupHeader {...defaultProps} onLeaveGroup={onLeaveGroup} />)

      await user.click(screen.getByRole('button', { name: 'Opções do grupo' }))
      await user.click(await screen.findByRole('menuitem', { name: 'Sair do grupo' }))

      expect(onLeaveGroup).toHaveBeenCalledTimes(1)
    })

    it('shows leaving text and disables button when leaving is true', async () => {
      const user = userEvent.setup({ delay: null })
      render(<GroupHeader {...defaultProps} leaving={true} />)

      await user.click(screen.getByRole('button', { name: 'Opções do grupo' }))

      const leaveBtn = await screen.findByRole('menuitem', { name: 'Saindo...' })
      expect(leaveBtn).toHaveAttribute('aria-disabled', 'true')
    })
  })

  describe('GroupMenu - Admin', () => {
    const adminProps = { ...defaultProps, isAdmin: true }

    it('shows edit and delete options', async () => {
      const user = userEvent.setup({ delay: null })
      render(<GroupHeader {...adminProps} />)

      const menuBtn = screen.getByRole('button', { name: 'Opções do grupo' })
      await user.click(menuBtn)

      expect(
        await screen.findByRole('menuitem', { name: 'Configurações do grupo' }),
      ).toBeInTheDocument()
      expect(screen.getByRole('menuitem', { name: 'Excluir grupo' })).toBeInTheDocument()
      expect(screen.queryByRole('menuitem', { name: 'Sair do grupo' })).not.toBeInTheDocument()
    })

    it('calls admin actions correctly', async () => {
      const user = userEvent.setup({ delay: null })
      const onOpenRename = vi.fn()
      const onDeleteGroup = vi.fn()
      render(
        <GroupHeader {...adminProps} onOpenRename={onOpenRename} onDeleteGroup={onDeleteGroup} />,
      )

      await user.click(screen.getByRole('button', { name: 'Opções do grupo' }))
      await user.click(await screen.findByRole('menuitem', { name: 'Configurações do grupo' }))
      expect(onOpenRename).toHaveBeenCalledTimes(1)
      await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument())

      await user.click(screen.getByRole('button', { name: 'Opções do grupo' }))
      await user.click(await screen.findByRole('menuitem', { name: 'Excluir grupo' }))
      expect(onDeleteGroup).toHaveBeenCalledTimes(1)
    })

    it('shows deleting text and disables button when deleting is true', async () => {
      const user = userEvent.setup({ delay: null })
      render(<GroupHeader {...adminProps} deleting={true} />)

      await user.click(screen.getByRole('button', { name: 'Opções do grupo' }))

      const deleteBtn = await screen.findByRole('menuitem', { name: 'Excluindo...' })
      expect(deleteBtn).toHaveAttribute('aria-disabled', 'true')
    })
  })

  describe('GroupMenu - Grupo e Conta', () => {
    const account = {
      user: { id: 'u1', email: 'ana@example.com', feature_flags: { create_group: true } },
      onLogout: vi.fn(),
      onCreate: vi.fn(),
      onJoin: vi.fn(),
    }
    const itemNames = (group: HTMLElement) =>
      Array.from(group.querySelectorAll('[role^="menuitem"]'), (item) => item.textContent)

    it.each([
      [true, 'Excluir grupo'],
      [false, 'Sair do grupo'],
    ])('separa as ações e deixa %s por último no bloco do grupo', async (isAdmin, last) => {
      const user = userEvent.setup({ delay: null })
      render(
        <GroupHeader
          {...defaultProps}
          isAdmin={isAdmin}
          onOpenRules={vi.fn()}
          account={account}
        />,
      )

      await user.click(screen.getByRole('button', { name: 'Opções do grupo' }))

      const group = await screen.findByRole('group', { name: 'Grupo' })
      expect(itemNames(group).at(-1)).toBe(last)
      expect(itemNames(screen.getByRole('group', { name: 'Conta' }))).toEqual([
        'Entrar com código',
        'Criar grupo',
        'Configurações',
        'Sistema',
        'Claro',
        'Escuro',
        'Sair',
      ])
    })

    it.each(['Opções do grupo', 'Menu de ana@example.com'])(
      'oferece o bloco Tema em %s',
      async (trigger) => {
        const user = userEvent.setup({ delay: null })
        render(<GroupHeader {...defaultProps} account={account} />)

        await user.click(screen.getByRole('button', { name: trigger }))

        const theme = await screen.findByRole('group', { name: 'Tema' })
        expect(itemNames(theme)).toEqual(['Sistema', 'Claro', 'Escuro'])
        await user.click(screen.getByRole('menuitemradio', { name: 'Claro' }))
        expect(localStorage.getItem('palpitae:tema')).toBe('light')
        setThemePreference('system')
      },
    )
  })

  describe('GroupMenu - Interactions', () => {
    it('closes menu on escape key', async () => {
      const user = userEvent.setup({ delay: null })
      render(<GroupHeader {...defaultProps} />)

      const menuBtn = screen.getByRole('button', { name: 'Opções do grupo' })
      await user.click(menuBtn)
      expect(await screen.findByRole('menu')).toBeInTheDocument()

      await user.keyboard('{Escape}')
      await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument())
      expect(menuBtn).toHaveFocus()
    })

    it('closes menu on outside click', async () => {
      const user = userEvent.setup({ delay: null })
      render(
        <div>
          <div data-testid="outside">Outside</div>
          <GroupHeader {...defaultProps} />
        </div>,
      )

      const menuBtn = screen.getByRole('button', { name: 'Opções do grupo' })
      await user.click(menuBtn)
      expect(await screen.findByRole('menu')).toBeInTheDocument()

      await user.click(screen.getByTestId('outside'))
      await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument())
    })

    it('carrega o Base UI só na primeira interação e abre no primeiro clique', async () => {
      resetBaseUiOverlaysForTest()
      const user = userEvent.setup({ delay: null })
      render(<GroupHeader {...defaultProps} />)
      expect(getBaseUiOverlays()).toBeNull()

      await user.click(screen.getByRole('button', { name: 'Opções do grupo' }))
      expect(await screen.findByRole('menuitem', { name: 'Sair do grupo' })).toBeInTheDocument()
      expect(getBaseUiOverlays()).not.toBeNull()

      await user.keyboard('{Escape}')
      await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument())
      expect(screen.getByRole('button', { name: 'Opções do grupo' })).toHaveFocus()
    })
  })
})

describe('GroupHeader regras', () => {
  const group = {
    name: 'My Group',
    competition_id: 'comp1',
    competition_name: 'Competition One',
    member_count: 2,
    user_position: 1,
    user_points: 0,
  }

  it.each([false, true])('oferece Regras do grupo no menu (admin: %s)', async (isAdmin) => {
    const user = userEvent.setup({ delay: null })
    const onOpenRules = vi.fn()
    render(
      <GroupHeader
        group={group}
        isAdmin={isAdmin}
        onOpenRename={vi.fn()}
        onOpenRules={onOpenRules}
        onDeleteGroup={vi.fn()}
        deleting={false}
        onLeaveGroup={vi.fn()}
        leaving={false}
      />,
    )

    const kebab = screen.getByRole('button', { name: 'Opções do grupo' })
    await user.click(kebab)
    await user.click(await screen.findByRole('menuitem', { name: 'Regras do grupo' }))

    expect(onOpenRules).toHaveBeenCalledOnce()
    await waitFor(() => expect(kebab).toHaveFocus())
  })
})
