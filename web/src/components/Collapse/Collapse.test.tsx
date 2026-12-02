import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import Collapse from './Collapse'

describe('Collapse', () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('mantém role="status" durante a saída e desmonta no transitionend', () => {
    const onExited = vi.fn()
    const { rerender } = render(
      <Collapse open onExited={onExited}>
        <p role="status">Configuração salva com sucesso.</p>
      </Collapse>,
    )

    const status = screen.getByRole('status')
    const outer = status.parentElement!.parentElement!

    rerender(
      <Collapse open={false} onExited={onExited}>
        <p role="status">Configuração salva com sucesso.</p>
      </Collapse>,
    )

    expect(screen.getByRole('status')).toBeInTheDocument()
    expect(outer.style.height).toBe('0px')
    expect(outer.style.opacity).toBe('0')

    const event = new Event('transitionend', { bubbles: true })
    Object.defineProperty(event, 'propertyName', { value: 'height' })
    fireEvent(outer, event)

    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    expect(onExited).toHaveBeenCalledTimes(1)
  })

  it('desmonta pela garantia por tempo quando não há transitionend', () => {
    vi.useFakeTimers()
    const onExited = vi.fn()
    const { rerender } = render(
      <Collapse open onExited={onExited}>
        <p role="status">Você entrou em Resenha</p>
      </Collapse>,
    )

    rerender(
      <Collapse open={false} onExited={onExited}>
        <p role="status">Você entrou em Resenha</p>
      </Collapse>,
    )

    expect(screen.getByRole('status')).toBeInTheDocument()

    act(() => {
      vi.advanceTimersByTime(250)
    })

    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    expect(onExited).toHaveBeenCalledTimes(1)
  })

  it('reverte a saída sem desmontar nem zerar quando reabre no meio', () => {
    vi.useFakeTimers()
    const onExited = vi.fn()
    const { rerender } = render(
      <Collapse open onExited={onExited}>
        <div>Conteúdo</div>
      </Collapse>,
    )

    const outer = screen.getByText('Conteúdo').parentElement!.parentElement!
    const inner = screen.getByText('Conteúdo').parentElement!
    Object.defineProperty(inner, 'scrollHeight', { value: 180, configurable: true })

    rerender(
      <Collapse open={false} onExited={onExited}>
        <div>Conteúdo</div>
      </Collapse>,
    )

    act(() => {
      vi.advanceTimersByTime(80)
    })

    rerender(
      <Collapse open onExited={onExited}>
        <div>Conteúdo</div>
      </Collapse>,
    )

    expect(outer.style.height).toBe('180px')
    expect(outer.style.opacity).toBe('1')
    expect(onExited).not.toHaveBeenCalled()

    act(() => {
      vi.advanceTimersByTime(300)
    })

    expect(screen.getByText('Conteúdo')).toBeInTheDocument()
    expect(outer.style.height).toBe('')
    expect(onExited).not.toHaveBeenCalled()
  })

  it('mantém no DOM com data-collapsed quando unmountOnExit é falso', () => {
    vi.useFakeTimers()
    const { rerender } = render(
      <Collapse open={false} unmountOnExit={false} id="convite">
        <p>Código ABCD</p>
      </Collapse>,
    )

    const outer = document.getElementById('convite')!
    expect(outer).toHaveAttribute('data-collapsed', 'true')
    expect(screen.getByText('Código ABCD')).toBeInTheDocument()

    rerender(
      <Collapse open unmountOnExit={false} id="convite">
        <p>Código ABCD</p>
      </Collapse>,
    )
    expect(outer).not.toHaveAttribute('data-collapsed')

    rerender(
      <Collapse open={false} unmountOnExit={false} id="convite">
        <p>Código ABCD</p>
      </Collapse>,
    )
    act(() => {
      vi.advanceTimersByTime(250)
    })
    expect(outer).toHaveAttribute('data-collapsed', 'true')
    expect(screen.getByText('Código ABCD')).toBeInTheDocument()
  })

  it('mantém a altura na troca de opacidade com movimento reduzido', () => {
    vi.useFakeTimers()
    const originalMatchMedia = window.matchMedia
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: vi.fn().mockReturnValue({
        matches: true,
        media: '(prefers-reduced-motion: reduce)',
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      }),
    })

    try {
      const { rerender } = render(
        <Collapse open>
          <p role="status">Salvo</p>
        </Collapse>,
      )

      const outer = screen.getByRole('status').parentElement!.parentElement!

      rerender(
        <Collapse open={false}>
          <p role="status">Salvo</p>
        </Collapse>,
      )

      expect(outer.style.height).toBe('')
      expect(outer.style.opacity).toBe('0')

      act(() => {
        vi.advanceTimersByTime(250)
      })

      expect(screen.queryByRole('status')).not.toBeInTheDocument()
    } finally {
      Object.defineProperty(window, 'matchMedia', {
        configurable: true,
        writable: true,
        value: originalMatchMedia,
      })
    }
  })
})
