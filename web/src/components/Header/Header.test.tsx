import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import * as ga from '../../analytics/ga'
import { getBaseUiOverlays, resetBaseUiOverlaysForTest } from '../../lib/loadBaseUiOverlays'
import Header from './Header'

vi.mock('../../analytics/ga', () => ({ trackEvent: vi.fn() }))
const mockTrackEvent = vi.mocked(ga.trackEvent)

const baseUser = {
  email: 'user@example.com',
  nickname: 'TestUser',
  avatar_url: undefined,
  feature_flags: {
    create_group: true,
  },
}

function renderHeader(props?: Partial<Parameters<typeof Header>[0]>) {
  const defaults = {
    user: baseUser,
    onCreateGroup: vi.fn(),
    onJoinGroup: vi.fn(),
    onLogout: vi.fn(),
  }
  return render(
    <MemoryRouter>
      <Header {...defaults} {...props} />
    </MemoryRouter>,
  )
}

describe('Header', () => {
  beforeEach(() => {
    localStorage.clear()
    document.documentElement.removeAttribute('data-theme')
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      configurable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: false,
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    })
  })

  it('renders action buttons', () => {
    renderHeader()
    expect(screen.getByRole('button', { name: 'Criar grupo' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Entrar com código' })).toBeInTheDocument()
  })

  it('calls onCreateGroup when Criar grupo is clicked', async () => {
    const onCreateGroup = vi.fn()
    renderHeader({ onCreateGroup })
    await userEvent.click(screen.getByRole('button', { name: 'Criar grupo' }))
    expect(onCreateGroup).toHaveBeenCalledOnce()
  })

  it('calls onJoinGroup when Entrar com código is clicked', async () => {
    const onJoinGroup = vi.fn()
    renderHeader({ onJoinGroup })
    await userEvent.click(screen.getByRole('button', { name: 'Entrar com código' }))
    expect(onJoinGroup).toHaveBeenCalledOnce()
  })

  it('hides Criar grupo when the user cannot create groups', () => {
    renderHeader({
      user: {
        ...baseUser,
        feature_flags: { create_group: false },
      },
    })
    expect(screen.queryByRole('button', { name: 'Criar grupo' })).not.toBeInTheDocument()
  })

  it('shows user nickname in menu trigger', () => {
    renderHeader()
    expect(screen.getByText('TestUser')).toBeInTheDocument()
  })

  it('shows user email when no nickname', () => {
    renderHeader({ user: { email: 'user@example.com' } })
    expect(screen.getByText('user@example.com')).toBeInTheDocument()
  })

  it('opens dropdown and calls onLogout when Sair is clicked', async () => {
    const onLogout = vi.fn()
    renderHeader({ onLogout })
    await userEvent.click(screen.getByText('TestUser'))
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Sair' }))
    expect(onLogout).toHaveBeenCalledOnce()
  })

  it('keeps Configurações as a router link inside the menu', async () => {
    renderHeader()
    await userEvent.click(screen.getByText('TestUser'))
    expect(await screen.findByRole('menuitem', { name: 'Configurações' })).toHaveAttribute(
      'href',
      '/configuracoes',
    )
  })

  it('closes the user menu on a click outside', async () => {
    renderHeader()
    await userEvent.click(screen.getByText('TestUser'))
    expect(await screen.findByRole('menu')).toBeInTheDocument()

    await userEvent.click(document.body)
    await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument())
  })

  it('closes the user menu with Escape and moves through the items with the arrows', async () => {
    const user = userEvent.setup()
    renderHeader()
    const trigger = screen.getByRole('button', { name: 'Menu de TestUser' })
    trigger.focus()
    await user.keyboard('{Enter}')
    const settings = await screen.findByRole('menuitem', { name: 'Configurações' })
    await waitFor(() => expect(settings).toHaveFocus())
    await user.keyboard('{ArrowDown}')
    expect(screen.getByRole('menuitemradio', { name: 'Sistema' })).toHaveFocus()
    await user.keyboard('{ArrowDown}{ArrowDown}{ArrowDown}')
    expect(screen.getByRole('menuitem', { name: 'Sair' })).toHaveFocus()

    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument())
    expect(trigger).toHaveFocus()
  })

  it('troca o tema pelo atalho do menu do avatar', async () => {
    renderHeader()
    await userEvent.click(screen.getByText('TestUser'))
    await userEvent.click(await screen.findByRole('menuitemradio', { name: 'Claro' }))
    expect(document.documentElement.getAttribute('data-theme')).toBe('light')
    expect(mockTrackEvent).toHaveBeenCalledWith('click_header_tema', { theme: 'light' })
  })

  it('shows the action labels as button text', () => {
    renderHeader()
    for (const name of ['Entrar com código', 'Criar grupo']) {
      const button = screen.getByRole('button', { name })
      expect(button).toHaveTextContent(name)
    }
  })

  it('labels the user menu trigger with the user name', () => {
    renderHeader()
    const trigger = screen.getByRole('button', { name: 'Menu de TestUser' })
    expect(trigger).toHaveAttribute('aria-expanded', 'false')
  })

  it('shows the avatar without alt text when the user has one', () => {
    const { container } = renderHeader({
      user: { ...baseUser, avatar_url: 'https://example.com/a.png' },
    })
    expect(container.querySelector('img[src="https://example.com/a.png"]')).toHaveAttribute(
      'alt',
      '',
    )
  })

  it('renders an initial as avatar fallback when the user has no avatar', () => {
    renderHeader({ user: { email: 'user@example.com', nickname: 'pedro' } })
    expect(screen.getByText('P')).toHaveAttribute('aria-hidden', 'true')
  })

  it('keeps an emoji whole as the avatar initial', () => {
    renderHeader({ user: { email: 'user@example.com', nickname: '🐯 Tigrão' } })
    expect(screen.getByText('🐯')).toHaveAttribute('aria-hidden', 'true')
  })

  it.each(['', '   '])('falls back to the email when the nickname is %j', (nickname) => {
    renderHeader({ user: { email: 'user@example.com', nickname } })
    expect(screen.getByRole('button', { name: 'Menu de user@example.com' })).toBeInTheDocument()
    expect(screen.getByText('U')).toHaveAttribute('aria-hidden', 'true')
  })

  it('swaps a broken avatar for the initial', () => {
    const { container } = renderHeader({
      user: { ...baseUser, avatar_url: 'https://example.com/broken.png' },
    })
    const img = container.querySelector('img[src="https://example.com/broken.png"]')
    expect(img).not.toBeNull()
    fireEvent.error(img!)
    expect(container.querySelector('img[src="https://example.com/broken.png"]')).toBeNull()
    expect(screen.getByText('T')).toHaveAttribute('aria-hidden', 'true')
  })

  it('renders logo as a link to home', () => {
    renderHeader()
    const link = screen.getByRole('link', { name: 'Ir para a home' })
    expect(link).toBeInTheDocument()
    expect(link).toHaveAttribute('href', '/')
  })

  it('carrega o Base UI só na primeira interação do menu e abre no primeiro clique', async () => {
    resetBaseUiOverlaysForTest()
    const user = userEvent.setup()
    renderHeader()
    const trigger = screen.getByRole('button', { name: 'Menu de TestUser' })
    expect(trigger).toHaveAttribute('aria-expanded', 'false')
    expect(getBaseUiOverlays()).toBeNull()

    await user.click(trigger)
    expect(await screen.findByRole('menuitem', { name: 'Sair' })).toBeInTheDocument()
    expect(getBaseUiOverlays()).not.toBeNull()

    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument())
    expect(screen.getByRole('button', { name: 'Menu de TestUser' })).toHaveFocus()
  })

  it('abre o menu no primeiro Enter mesmo antes do Base UI carregar', async () => {
    resetBaseUiOverlaysForTest()
    const user = userEvent.setup()
    renderHeader()
    const trigger = screen.getByRole('button', { name: 'Menu de TestUser' })
    expect(getBaseUiOverlays()).toBeNull()

    trigger.focus()
    await user.keyboard('{Enter}')
    const settings = await screen.findByRole('menuitem', { name: 'Configurações' })
    await waitFor(() => expect(settings).toHaveFocus())
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument())
    expect(screen.getByRole('button', { name: 'Menu de TestUser' })).toHaveFocus()
  })
})

describe('Header – analytics', () => {
  beforeEach(() => mockTrackEvent.mockClear())

  it('fires click_header_entrar_grupo when Entrar com código is clicked', async () => {
    renderHeader()
    await userEvent.click(screen.getByRole('button', { name: 'Entrar com código' }))
    expect(mockTrackEvent).toHaveBeenCalledWith('click_header_entrar_grupo')
  })

  it('fires click_header_criar_grupo when Criar grupo is clicked', async () => {
    renderHeader()
    await userEvent.click(screen.getByRole('button', { name: 'Criar grupo' }))
    expect(mockTrackEvent).toHaveBeenCalledWith('click_header_criar_grupo')
  })

  it('fires click_header_user_menu only when the menu opens', async () => {
    renderHeader()
    await userEvent.click(screen.getByText('TestUser'))
    await screen.findByRole('menu')
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument())
    expect(mockTrackEvent.mock.calls).toEqual([['click_header_user_menu']])
  })

  it('fires click_header_logout when Sair is clicked', async () => {
    renderHeader()
    await userEvent.click(screen.getByText('TestUser'))
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Sair' }))
    expect(mockTrackEvent).toHaveBeenCalledWith('click_header_logout')
  })

  it('fires click_header_configuracoes when Configurações is clicked', async () => {
    renderHeader()
    await userEvent.click(screen.getByText('TestUser'))
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Configurações' }))
    expect(mockTrackEvent).toHaveBeenCalledWith('click_header_configuracoes')
  })

  it('fires click_header_logo when the logo link is clicked', async () => {
    renderHeader()
    await userEvent.click(screen.getByRole('link', { name: 'Ir para a home' }))
    expect(mockTrackEvent).toHaveBeenCalledWith('click_header_logo')
  })
})
