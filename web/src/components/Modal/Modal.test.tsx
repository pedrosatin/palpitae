import { useState } from 'react'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest'
import {
  getBaseUiOverlays,
  loadBaseUiOverlays,
  resetBaseUiOverlaysForTest,
  type BaseUiOverlays,
} from '../../lib/loadBaseUiOverlays'
import { resetChunkRecoveryForTest } from '../../lib/chunkRecovery'
import { watchUnhandledRejections } from '../../test-utils'
import Modal from './Modal'

function renderModal(props?: Partial<Parameters<typeof Modal>[0]>) {
  const defaults = {
    isOpen: true,
    onClose: vi.fn(),
    title: 'Test Modal',
    analyticsId: 'criar_grupo' as const,
    children: <p>Modal body</p>,
  }
  return render(<Modal {...defaults} {...props} />)
}

describe('Modal', () => {
  afterEach(() => {
    delete (window as Partial<Window>).gtag
  })

  it('leva o foco para dentro do diálogo ao abrir', async () => {
    renderModal()
    await waitFor(() => expect(screen.getByRole('dialog')).toHaveFocus())
  })

  it('dá ao diálogo o título como nome acessível', () => {
    renderModal({ title: 'Palpites de Rafa' })
    expect(screen.getByRole('dialog', { name: 'Palpites de Rafa' })).toBeInTheDocument()
  })

  it('devolve o foco ao elemento que abriu o modal', async () => {
    function Harness({ withInput = false }: { withInput?: boolean }) {
      const [open, setOpen] = useState(false)
      return (
        <>
          <button onClick={() => setOpen(true)}>Abrir</button>
          <Modal
            isOpen={open}
            onClose={() => setOpen(false)}
            title="Teste"
            analyticsId="criar_grupo"
          >
            {withInput ? <input aria-label="Campo" autoFocus /> : <p>Corpo</p>}
          </Modal>
        </>
      )
    }
    const user = userEvent.setup()
    const { unmount } = render(<Harness />)
    const opener = screen.getByRole('button', { name: 'Abrir' })
    await user.click(opener)
    await waitFor(() => expect(screen.getByRole('dialog')).toHaveFocus())
    await user.click(screen.getByRole('button', { name: 'Fechar' }))
    await waitFor(() => expect(opener).toHaveFocus())
    unmount()

    render(<Harness withInput />)
    await user.click(screen.getByRole('button', { name: 'Abrir' }))
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'Campo' })).toHaveFocus())
    await user.click(screen.getByRole('button', { name: 'Fechar' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Abrir' })).toHaveFocus())
  })

  it('renders nothing when isOpen is false', () => {
    renderModal({ isOpen: false })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('renders title and children when open', () => {
    renderModal()
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(screen.getByText('Test Modal')).toBeInTheDocument()
    expect(screen.getByText('Modal body')).toBeInTheDocument()
  })

  it('calls onClose when close button is clicked and sends fixed analyticsId instead of title', async () => {
    const gtag = vi.fn()
    window.gtag = gtag
    const onClose = vi.fn()
    renderModal({ onClose, title: 'Título Livre Privado', analyticsId: 'palpites_membro' })
    await userEvent.click(screen.getByRole('button', { name: 'Fechar' }))
    expect(onClose).toHaveBeenCalledOnce()
    expect(gtag).toHaveBeenCalledWith('event', 'click_modal_fechar', { modal: 'palpites_membro' })
    expect(JSON.stringify(gtag.mock.calls)).not.toContain('Título Livre Privado')
  })

  it('calls onClose when overlay is clicked', async () => {
    const onClose = vi.fn()
    renderModal({ onClose })
    await userEvent.click(screen.getByRole('dialog').parentElement as HTMLElement)
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce())
  })

  it('does not call onClose when modal content is clicked', async () => {
    const onClose = vi.fn()
    renderModal({ onClose })
    await userEvent.click(screen.getByText('Modal body'))
    expect(onClose).not.toHaveBeenCalled()
  })

  it('calls onClose when Escape key is pressed', async () => {
    const onClose = vi.fn()
    renderModal({ onClose })
    await waitFor(() => expect(screen.getByRole('dialog')).toHaveFocus())
    await userEvent.keyboard('{Escape}')
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('calls onOpenChangeComplete(false) after closing', async () => {
    const onOpenChangeComplete = vi.fn()
    function Harness() {
      const [open, setOpen] = useState(true)
      return (
        <Modal
          isOpen={open}
          onClose={() => setOpen(false)}
          onOpenChangeComplete={onOpenChangeComplete}
          title="Fechamento"
          analyticsId="criar_grupo"
        >
          <p>Corpo</p>
        </Modal>
      )
    }
    render(<Harness />)
    await userEvent.click(screen.getByRole('button', { name: 'Fechar' }))
    await waitFor(() => expect(onOpenChangeComplete).toHaveBeenCalledWith(false))
  })

  it('carrega o Base UI só na primeira abertura e abre sem segundo clique', async () => {
    resetBaseUiOverlaysForTest()
    function Harness() {
      const [open, setOpen] = useState(false)
      return (
        <>
          <button onClick={() => setOpen(true)}>Abrir</button>
          <Modal
            isOpen={open}
            onClose={() => setOpen(false)}
            title="Sob demanda"
            analyticsId="criar_grupo"
          >
            <p>Corpo</p>
          </Modal>
        </>
      )
    }
    const user = userEvent.setup()
    render(<Harness />)
    expect(getBaseUiOverlays()).toBeNull()

    const opener = screen.getByRole('button', { name: 'Abrir' })
    await user.click(opener)
    const dialog = await screen.findByRole('dialog', { name: 'Sob demanda' })
    expect(getBaseUiOverlays()).not.toBeNull()
    await waitFor(() => expect(dialog).toHaveFocus())

    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    await waitFor(() => expect(opener).toHaveFocus())
  })
})

describe('Modal sem o chunk do Base UI', () => {
  beforeEach(() => {
    resetChunkRecoveryForTest({ reload: vi.fn(), recentReload: true })
  })

  afterEach(async () => {
    resetChunkRecoveryForTest()
    resetBaseUiOverlaysForTest()
    await loadBaseUiOverlays()
  })

  function failingOnce() {
    return vi
      .fn<() => Promise<BaseUiOverlays>>()
      .mockRejectedValueOnce(new Error('chunk 404'))
      .mockImplementation(() => import('../../lib/base-ui-overlays'))
  }

  it('mostra o fundo ocupado enquanto o chunk carrega e abre quando chega', async () => {
    let finishImport: (mod: BaseUiOverlays) => void = () => {}
    resetBaseUiOverlaysForTest({
      importer: () =>
        new Promise((resolve) => {
          finishImport = resolve
        }),
    })
    renderModal({ title: 'Carregando' })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(document.querySelector('[aria-busy="true"]')).toBeInTheDocument()

    finishImport(await import('../../lib/base-ui-overlays'))
    expect(await screen.findByRole('dialog', { name: 'Carregando' })).toBeInTheDocument()
    expect(document.querySelector('[aria-busy="true"]')).not.toBeInTheDocument()
  })

  it('na primeira falha recarrega a página sozinha e espera sem aviso', async () => {
    const settle = watchUnhandledRejections()
    const importer = vi.fn(() => Promise.reject<BaseUiOverlays>(new Error('chunk 404')))
    const reload = vi.fn()
    resetChunkRecoveryForTest({ reload })
    resetBaseUiOverlaysForTest({ importer })
    renderModal()

    await waitFor(() => expect(reload).toHaveBeenCalledOnce())
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(document.querySelector('[aria-busy="true"]')).toBeInTheDocument()
    expect(await settle()).toEqual([])
  })

  it('na falha do import mostra o aviso, e Tentar de novo abre o diálogo', async () => {
    const settle = watchUnhandledRejections()
    const importer = failingOnce()
    resetBaseUiOverlaysForTest({ importer })
    const user = userEvent.setup()
    renderModal({ title: 'Regras' })

    const notice = await screen.findByRole('alertdialog', { name: 'Não foi possível abrir agora.' })
    const retry = within(notice).getByRole('button', { name: 'Tentar de novo' })
    await waitFor(() => expect(retry).toHaveFocus())
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    await user.click(retry)
    expect(await screen.findByRole('dialog', { name: 'Regras' })).toBeInTheDocument()
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(importer).toHaveBeenCalledTimes(2)
    expect(await settle()).toEqual([])
  })

  it('se a nova tentativa também falha, recarrega a página', async () => {
    const settle = watchUnhandledRejections()
    const importer = vi.fn(() => Promise.reject<BaseUiOverlays>(new Error('chunk 404')))
    const reload = vi.fn()
    resetChunkRecoveryForTest({ reload, recentReload: true })
    resetBaseUiOverlaysForTest({ importer })
    const user = userEvent.setup()
    renderModal()

    const notice = await screen.findByRole('alertdialog')
    expect(reload).not.toHaveBeenCalled()
    await user.click(within(notice).getByRole('button', { name: 'Tentar de novo' }))
    await waitFor(() => expect(reload).toHaveBeenCalledOnce())
    expect(importer).toHaveBeenCalledTimes(2)
    expect(await settle()).toEqual([])
  })

  it('na falha, Fechar chama o onClose e a próxima abertura tenta de novo', async () => {
    const settle = watchUnhandledRejections()
    const importer = failingOnce()
    resetBaseUiOverlaysForTest({ importer })
    const onClose = vi.fn()
    function Harness() {
      const [open, setOpen] = useState(false)
      return (
        <>
          <button onClick={() => setOpen(true)}>Abrir</button>
          <Modal
            isOpen={open}
            onClose={() => {
              onClose()
              setOpen(false)
            }}
            title="Reaberto"
            analyticsId="criar_grupo"
          >
            <p>Corpo</p>
          </Modal>
        </>
      )
    }
    const user = userEvent.setup()
    render(<Harness />)

    await user.click(screen.getByRole('button', { name: 'Abrir' }))
    const notice = await screen.findByRole('alertdialog')
    await user.click(within(notice).getByRole('button', { name: 'Fechar' }))
    expect(onClose).toHaveBeenCalledOnce()
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(document.querySelector('[aria-busy]')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Abrir' }))
    expect(await screen.findByRole('dialog', { name: 'Reaberto' })).toBeInTheDocument()
    expect(importer).toHaveBeenCalledTimes(2)
    expect(await settle()).toEqual([])
  })

  it('prende Tab e Shift+Tab entre Tentar de novo e Fechar no aviso de falha', async () => {
    const settle = watchUnhandledRejections()
    const importer = vi.fn(() => Promise.reject<BaseUiOverlays>(new Error('chunk 404')))
    resetBaseUiOverlaysForTest({ importer })
    const user = userEvent.setup()
    render(
      <>
        <button>Antes</button>
        <Modal isOpen onClose={vi.fn()} title="Falha" analyticsId="criar_grupo">
          <p>Corpo</p>
        </Modal>
        <button>Depois</button>
      </>,
    )

    const notice = await screen.findByRole('alertdialog')
    const closeBtn = within(notice).getByRole('button', { name: 'Fechar' })
    const retryBtn = within(notice).getByRole('button', { name: 'Tentar de novo' })
    await waitFor(() => expect(retryBtn).toHaveFocus())

    await user.tab()
    expect(closeBtn).toHaveFocus()
    await user.tab()
    expect(retryBtn).toHaveFocus()
    await user.tab()
    expect(closeBtn).toHaveFocus()

    await user.tab({ shift: true })
    expect(retryBtn).toHaveFocus()
    await user.tab({ shift: true })
    expect(closeBtn).toHaveFocus()
    await user.tab({ shift: true })
    expect(retryBtn).toHaveFocus()
    expect(await settle()).toEqual([])
  })

  it('devolve o foco ao gatilho depois de Fechar e de Escape no aviso de falha', async () => {
    const settle = watchUnhandledRejections()
    const importer = vi.fn(() => Promise.reject<BaseUiOverlays>(new Error('chunk 404')))
    resetBaseUiOverlaysForTest({ importer })
    const onClose = vi.fn()
    function Harness() {
      const [open, setOpen] = useState(false)
      return (
        <>
          <button onClick={() => setOpen(true)}>Abrir</button>
          <Modal
            isOpen={open}
            onClose={() => {
              onClose()
              setOpen(false)
            }}
            title="Falha"
            analyticsId="criar_grupo"
          >
            <p>Corpo</p>
          </Modal>
        </>
      )
    }
    const user = userEvent.setup()
    render(<Harness />)
    const opener = screen.getByRole('button', { name: 'Abrir' })

    await user.click(opener)
    const noticeByButton = await screen.findByRole('alertdialog')
    await user.click(within(noticeByButton).getByRole('button', { name: 'Fechar' }))
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(opener).toHaveFocus()

    await user.click(opener)
    const noticeByEscape = await screen.findByRole('alertdialog')
    await waitFor(() =>
      expect(within(noticeByEscape).getByRole('button', { name: 'Tentar de novo' })).toHaveFocus(),
    )
    await user.keyboard('{Escape}')
    expect(onClose).toHaveBeenCalledTimes(2)
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(opener).toHaveFocus()
    expect(await settle()).toEqual([])
  })

  it('trava a rolagem do body no fundo de espera e no aviso de falha, e limpa ao desmontar', async () => {
    const settle = watchUnhandledRejections()
    let rejectImport: (reason?: unknown) => void = () => {}
    resetBaseUiOverlaysForTest({
      importer: () =>
        new Promise<BaseUiOverlays>((_resolve, reject) => {
          rejectImport = reject
        }),
    })
    const clientWidthDescriptor = Object.getOwnPropertyDescriptor(
      document.documentElement,
      'clientWidth',
    )
    const innerWidthDescriptor = Object.getOwnPropertyDescriptor(window, 'innerWidth')
    Object.defineProperty(document.documentElement, 'clientWidth', {
      configurable: true,
      value: 1265,
    })
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      value: 1280,
    })

    try {
      const { unmount } = renderModal({ title: 'Trava' })
      expect(document.querySelector('[aria-busy="true"]')).toBeInTheDocument()
      expect(document.body.style.overflow).toBe('hidden')
      expect(document.body.style.paddingRight).toBe('15px')

      rejectImport(new Error('chunk 404'))
      await screen.findByRole('alertdialog')
      expect(document.body.style.overflow).toBe('hidden')
      expect(document.body.style.paddingRight).toBe('15px')

      unmount()
      expect(document.body.style.overflow).toBe('')
      expect(document.body.style.paddingRight).toBe('')
      expect(await settle()).toEqual([])
    } finally {
      if (clientWidthDescriptor) {
        Object.defineProperty(document.documentElement, 'clientWidth', clientWidthDescriptor)
      } else {
        delete (document.documentElement as unknown as Record<string, unknown>).clientWidth
      }
      if (innerWidthDescriptor) {
        Object.defineProperty(window, 'innerWidth', innerWidthDescriptor)
      }
    }
  })

  it('solta a trava do fallback quando o Base UI assume e limpa ao fechar o diálogo', async () => {
    let finishImport: (mod: BaseUiOverlays) => void = () => {}
    resetBaseUiOverlaysForTest({
      importer: () =>
        new Promise((resolve) => {
          finishImport = resolve
        }),
    })
    function Harness() {
      const [open, setOpen] = useState(true)
      return (
        <Modal
          isOpen={open}
          onClose={() => setOpen(false)}
          title="Transição"
          analyticsId="criar_grupo"
        >
          <p>Corpo</p>
        </Modal>
      )
    }
    const user = userEvent.setup()
    render(<Harness />)
    expect(document.body.style.overflow).toBe('hidden')

    finishImport(await import('../../lib/base-ui-overlays'))
    await screen.findByRole('dialog', { name: 'Transição' })
    await user.click(screen.getByRole('button', { name: 'Fechar' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    await waitFor(() => expect(document.body.style.overflow).toBe(''))
    expect(document.body.style.paddingRight).toBe('')
  })
})
