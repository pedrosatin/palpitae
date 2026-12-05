import { act, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import GroupLinkSection from './GroupLinkSection'

const PUBLIC_ID = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'

vi.mock('../../analytics/ga', () => ({
  trackEvent: vi.fn(),
}))

vi.mock('../../components/ShareButtons', () => ({
  default: ({ shareLink }: { shareLink: string }) => (
    <div data-testid="share-buttons">{shareLink}</div>
  ),
}))

describe('GroupLinkSection', () => {
  beforeEach(() => {
    Object.assign(navigator, {
      clipboard: { writeText: vi.fn().mockResolvedValue(undefined) },
    })
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  it('mostra o link /grupo/ sem código de convite e copia', async () => {
    render(<GroupLinkSection publicId={PUBLIC_ID} groupName="Firma" />)
    expect(screen.getByRole('heading', { name: 'Link do grupo' })).toBeInTheDocument()
    const link = `${window.location.origin}/grupo/${PUBLIC_ID}`
    expect(screen.getAllByText(link).length).toBeGreaterThan(0)
    expect(screen.queryByText(/ABCD-EFGH/i)).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /Copiar link/i }))
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith(link)
  })

  it('volta o rótulo depois de 2 s e não deixa timer vivo no desmonte', async () => {
    vi.useFakeTimers()
    const { unmount } = render(<GroupLinkSection publicId={PUBLIC_ID} groupName="Firma" />)
    const button = screen.getByRole('button', { name: /Copiar link/i })

    await act(async () => {
      fireEvent.click(button)
    })
    expect(button).toHaveAccessibleName('Copiado!')
    act(() => {
      vi.advanceTimersByTime(2000)
    })
    expect(button).toHaveAccessibleName('Copiar link')

    await act(async () => {
      fireEvent.click(button)
    })
    unmount()
    expect(vi.getTimerCount()).toBe(0)
  })
})
