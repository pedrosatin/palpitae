import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as ga from '../../analytics/ga'
import ShareButtons, { WhatsAppShareButton } from './ShareButtons'

vi.mock('../../analytics/ga', () => ({ trackEvent: vi.fn() }))
const mockTrackEvent = vi.mocked(ga.trackEvent)

const LINK = 'https://palpitae.com.br/convite/ABCD-EF23'

function disableWebShare() {
  Reflect.deleteProperty(navigator as unknown as Record<string, unknown>, 'share')
}

function enableWebShare(impl: (data: ShareData) => Promise<void>) {
  Object.assign(navigator, { share: vi.fn(impl) })
  return navigator.share as ReturnType<typeof vi.fn>
}

beforeEach(() => {
  mockTrackEvent.mockClear()
  Object.assign(navigator, {
    clipboard: { writeText: vi.fn().mockResolvedValue(undefined) },
  })
})

afterEach(() => {
  disableWebShare()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('ShareButtons', () => {
  it('renders the three share controls', () => {
    disableWebShare()
    render(<ShareButtons shareLink={LINK} eventContext="group_detail" />)
    expect(screen.getByRole('button', { name: 'Compartilhar' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Compartilhar no WhatsApp' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Compartilhar no X' })).toBeInTheDocument()
  })

  it('uses the native Web Share sheet when available and tracks the event', async () => {
    const share = enableWebShare(() => Promise.resolve())
    render(<ShareButtons shareLink={LINK} eventContext="group_detail" />)

    await userEvent.click(screen.getByRole('button', { name: 'Compartilhar' }))

    expect(mockTrackEvent).toHaveBeenCalledWith('click_group_detail_compartilhar')
    expect(share).toHaveBeenCalledWith(expect.objectContaining({ title: 'Palpitae', url: LINK }))
    expect(navigator.clipboard.writeText).not.toHaveBeenCalled()
    expect(mockTrackEvent).toHaveBeenCalledWith('share_invite', {
      method: 'native',
      context: 'group_detail',
    })
  })

  it('treats an aborted share as a no-op (no clipboard fallback)', async () => {
    enableWebShare(() => Promise.reject(new DOMException('cancelled', 'AbortError')))
    render(<ShareButtons shareLink={LINK} eventContext="group_detail" />)

    await userEvent.click(screen.getByRole('button', { name: 'Compartilhar' }))

    expect(navigator.clipboard.writeText).not.toHaveBeenCalled()
    expect(screen.queryByText('Link copiado!')).not.toBeInTheDocument()
    expect(mockTrackEvent).not.toHaveBeenCalledWith('share_invite', expect.anything())
  })

  it('falls back to copying the link when a non-abort share error occurs', async () => {
    enableWebShare(() => Promise.reject(new DOMException('blocked', 'NotAllowedError')))
    render(<ShareButtons shareLink={LINK} eventContext="group_detail" />)

    await userEvent.click(screen.getByRole('button', { name: 'Compartilhar' }))

    expect(navigator.clipboard.writeText).toHaveBeenCalledWith(LINK)
    await waitFor(() => expect(screen.getByText('Link copiado!')).toBeInTheDocument())
  })

  it('copies the link when Web Share is unsupported', async () => {
    disableWebShare()
    render(<ShareButtons shareLink={LINK} eventContext="create_group" />)

    await userEvent.click(screen.getByRole('button', { name: 'Compartilhar' }))

    expect(mockTrackEvent).toHaveBeenCalledWith('click_create_group_compartilhar')
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith(LINK)
    await waitFor(() => expect(screen.getByText('Link copiado!')).toBeInTheDocument())
    expect(mockTrackEvent).toHaveBeenCalledWith('share_invite', {
      method: 'copy_link',
      context: 'create_group',
    })
  })

  it('restores the label two seconds after copying', async () => {
    disableWebShare()
    vi.useFakeTimers()
    render(<ShareButtons shareLink={LINK} eventContext="create_group" />)

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Compartilhar' }))
    })
    act(() => {
      vi.advanceTimersByTime(1999)
    })
    expect(screen.getByRole('button', { name: 'Link copiado!' })).toBeInTheDocument()
    act(() => {
      vi.advanceTimersByTime(1)
    })
    expect(screen.getByRole('button', { name: 'Compartilhar' })).toBeInTheDocument()
  })

  it('leaves no pending timer when unmounted while the copy notice shows', async () => {
    disableWebShare()
    vi.useFakeTimers()
    const { unmount } = render(<ShareButtons shareLink={LINK} eventContext="create_group" />)

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Compartilhar' }))
    })
    expect(screen.getByRole('button', { name: 'Link copiado!' })).toBeInTheDocument()
    unmount()

    expect(vi.getTimerCount()).toBe(0)
  })

  it('starts no timer when the copy resolves after unmount', async () => {
    disableWebShare()
    vi.useFakeTimers()
    let finish!: () => void
    vi.mocked(navigator.clipboard.writeText).mockReturnValue(
      new Promise((resolve) => {
        finish = resolve
      }),
    )
    const { unmount } = render(<ShareButtons shareLink={LINK} eventContext="create_group" />)

    fireEvent.click(screen.getByRole('button', { name: 'Compartilhar' }))
    unmount()
    await act(async () => finish())

    expect(vi.getTimerCount()).toBe(0)
  })

  it('opens WhatsApp with the prefilled link and tracks the event', async () => {
    disableWebShare()
    const open = vi.spyOn(window, 'open').mockReturnValue(null)
    render(<ShareButtons shareLink={LINK} eventContext="group_detail" />)

    await userEvent.click(screen.getByRole('button', { name: 'Compartilhar no WhatsApp' }))

    expect(mockTrackEvent).toHaveBeenCalledWith('click_group_detail_whatsapp')
    const url = open.mock.calls[0][0] as string
    expect(url).toContain('https://wa.me/?text=')
    expect(url).toContain(encodeURIComponent(LINK))
    expect(mockTrackEvent).toHaveBeenCalledWith('share_invite', {
      method: 'whatsapp',
      context: 'group_detail',
    })
  })

  it('sends the custom message with the link to WhatsApp', async () => {
    disableWebShare()
    const open = vi.spyOn(window, 'open').mockReturnValue(null)
    const message = 'Entra no meu bolão "Os Craques" no Palpitae:'
    render(<ShareButtons shareLink={LINK} eventContext="group_detail" message={message} />)

    await userEvent.click(screen.getByRole('button', { name: 'Compartilhar no WhatsApp' }))

    const url = new URL(open.mock.calls[0][0] as string)
    expect(url.searchParams.get('text')).toBe(`${message} ${LINK}`)
  })

  it('opens X/Twitter with the prefilled link and tracks the event', async () => {
    disableWebShare()
    const open = vi.spyOn(window, 'open').mockReturnValue(null)
    render(<ShareButtons shareLink={LINK} eventContext="create_group" />)

    await userEvent.click(screen.getByRole('button', { name: 'Compartilhar no X' }))

    expect(mockTrackEvent).toHaveBeenCalledWith('click_create_group_twitter')
    const url = open.mock.calls[0][0] as string
    expect(url).toContain('twitter.com/intent/tweet')
    expect(url).toContain(`url=${encodeURIComponent(LINK)}`)
  })
})

describe('ShareButtons secondary', () => {
  it('hides the WhatsApp icon and keeps Compartilhar and X', () => {
    disableWebShare()
    render(<ShareButtons shareLink={LINK} eventContext="create_group" secondary />)

    expect(
      screen.queryByRole('button', { name: 'Compartilhar no WhatsApp' }),
    ).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Compartilhar' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Compartilhar no X' })).toBeInTheDocument()
  })
})

describe('WhatsAppShareButton', () => {
  const MESSAGE = 'Rodada 35 do bolão Realidade do BR. Ana ainda não palpitou.'

  function stubPointer(coarse: boolean) {
    vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({ matches: coarse }))
  }

  function renderButton() {
    render(
      <WhatsAppShareButton
        label="Lembrar no WhatsApp"
        message={MESSAGE}
        shareLink={LINK}
        eventContext="group_picks_lembrete"
      />,
    )
    return screen.getByRole('button', { name: 'Lembrar no WhatsApp' })
  }

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('abre o menu nativo no celular e não abre o link do WhatsApp', async () => {
    stubPointer(true)
    const share = enableWebShare(() => Promise.resolve())
    const open = vi.spyOn(window, 'open').mockReturnValue(null)

    await userEvent.click(renderButton())

    expect(share).toHaveBeenCalledWith({ title: 'Palpitae', text: MESSAGE, url: LINK })
    expect(open).not.toHaveBeenCalled()
    expect(mockTrackEvent).toHaveBeenCalledWith('click_group_picks_lembrete_whatsapp')
  })

  it('abre o link do WhatsApp no desktop mesmo com menu nativo disponível', async () => {
    stubPointer(false)
    const share = enableWebShare(() => Promise.resolve())
    const open = vi.spyOn(window, 'open').mockReturnValue(null)

    await userEvent.click(renderButton())

    expect(share).not.toHaveBeenCalled()
    const url = new URL(open.mock.calls[0][0] as string)
    expect(url.hostname).toBe('wa.me')
    expect(url.searchParams.get('text')).toBe(`${MESSAGE} ${LINK}`)
  })

  it('abre o link do WhatsApp sem matchMedia', async () => {
    disableWebShare()
    const open = vi.spyOn(window, 'open').mockReturnValue(null)
    await userEvent.click(renderButton())
    expect(open).toHaveBeenCalledOnce()
  })

  it('não faz nada quando o menu nativo é cancelado', async () => {
    stubPointer(true)
    enableWebShare(() => Promise.reject(new DOMException('cancelled', 'AbortError')))
    const open = vi.spyOn(window, 'open').mockReturnValue(null)

    await userEvent.click(renderButton())

    expect(open).not.toHaveBeenCalled()
  })

  it('não faz nada quando o toque duplo com o menu aberto gera InvalidStateError', async () => {
    stubPointer(true)
    enableWebShare(() => Promise.reject(new DOMException('already open', 'InvalidStateError')))
    const open = vi.spyOn(window, 'open').mockReturnValue(null)

    await userEvent.click(renderButton())

    expect(open).not.toHaveBeenCalled()
  })

  it('cai no link do WhatsApp quando o menu nativo falha', async () => {
    stubPointer(true)
    enableWebShare(() => Promise.reject(new DOMException('blocked', 'NotAllowedError')))
    const open = vi.spyOn(window, 'open').mockReturnValue(null)

    await userEvent.click(renderButton())

    expect(open).toHaveBeenCalledOnce()
  })

  function renderWithOnShared(onShared: (method: 'native' | 'whatsapp') => void) {
    render(
      <WhatsAppShareButton
        label="Chamar no WhatsApp"
        message={MESSAGE}
        shareLink={LINK}
        eventContext="create_group"
        prominent
        onShared={onShared}
      />,
    )
    return screen.getByRole('button', { name: 'Chamar no WhatsApp' })
  }

  it('avisa quando o menu nativo conclui', async () => {
    stubPointer(true)
    enableWebShare(() => Promise.resolve())
    const onShared = vi.fn()

    await userEvent.click(renderWithOnShared(onShared))

    expect(onShared).toHaveBeenCalledExactlyOnceWith('native')
  })

  it('avisa quando o link do WhatsApp abre', async () => {
    stubPointer(false)
    vi.spyOn(window, 'open').mockReturnValue(null)
    const onShared = vi.fn()

    await userEvent.click(renderWithOnShared(onShared))

    expect(onShared).toHaveBeenCalledExactlyOnceWith('whatsapp')
  })

  it('não avisa quando o menu nativo é cancelado', async () => {
    stubPointer(true)
    enableWebShare(() => Promise.reject(new DOMException('cancelled', 'AbortError')))
    const onShared = vi.fn()

    await userEvent.click(renderWithOnShared(onShared))

    expect(onShared).not.toHaveBeenCalled()
  })

  it('fica fora do evento de convite compartilhado', async () => {
    stubPointer(true)
    enableWebShare(() => Promise.resolve())

    await userEvent.click(renderButton())

    expect(mockTrackEvent).not.toHaveBeenCalledWith('share_invite', expect.anything())
  })
})
