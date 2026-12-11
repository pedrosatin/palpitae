import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import * as ga from '../../analytics/ga'
import * as card from '../../lib/roundPicksShareCard'
import * as shareImage from '../../lib/shareImage'
import type { Match, Prediction } from '../MatchCard/types'
import SavedPicksShare from './SavedPicksShare'

vi.mock('../../analytics/ga', () => ({ trackEvent: vi.fn() }))
const mockTrackEvent = vi.mocked(ga.trackEvent)

const match = {
  id: 'm1',
  start_time: '2026-12-12T19:00:00Z',
  status: 'scheduled',
  home_score: null,
  away_score: null,
  phase: 'league',
  round: '12',
  round_label: 'Rodada 12',
  group_name: null,
  home_team_id: 'fla',
  home_team_name: 'Flamengo',
  home_team_short_name: 'FLA',
  home_team_logo: '',
  away_team_id: 'pal',
  away_team_name: 'Palmeiras',
  away_team_short_name: 'PAL',
  away_team_logo: '',
} satisfies Match

const prediction: Prediction = {
  id: 'p1',
  match_id: 'm1',
  predicted_home_score: 2,
  predicted_away_score: 1,
  points_awarded: 0,
  locked: false,
  updated_at: '2026-12-10T12:00:00Z',
}

function renderShare(props: Partial<Parameters<typeof SavedPicksShare>[0]> = {}) {
  return render(
    <SavedPicksShare
      groupName="Os Craques"
      roundKey="12"
      roundLabel="Rodada 12"
      matches={[match]}
      predictions={new Map([['m1', prediction]])}
      shareLink={null}
      {...props}
    />,
  )
}

const share = () => fireEvent.click(screen.getByRole('button', { name: 'Compartilhar palpite' }))

describe('SavedPicksShare', () => {
  beforeEach(() => {
    mockTrackEvent.mockClear()
    vi.spyOn(card, 'renderRoundPicksShareCardBlob').mockResolvedValue(
      new Blob(['png'], { type: 'image/png' }),
    )
    vi.spyOn(window, 'open').mockReturnValue(null)
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('em grupo, compartilha pelo menu nativo e registra share_round_picks sem convite', async () => {
    const spy = vi.spyOn(shareImage, 'shareOrDownloadImage').mockResolvedValue('shared')
    renderShare({ shareLink: 'https://palpitae.com.br/grupo/abc' })

    expect(screen.getByRole('region', { name: 'Palpite salvo' })).toHaveTextContent(
      'Manda pro grupo e começa a resenha',
    )
    expect(screen.queryByRole('button', { name: 'WhatsApp' })).not.toBeInTheDocument()
    share()

    await waitFor(() => expect(spy).toHaveBeenCalled())
    const [, fileName, text] = spy.mock.calls[0]
    expect(fileName).toBe('palpitae-palpite-rodada-12.png')
    expect(text).toContain('https://palpitae.com.br/grupo/abc')
    await waitFor(() =>
      expect(mockTrackEvent).toHaveBeenCalledWith('share_round_picks', {
        method: 'native',
        context: 'predictions_save',
      }),
    )
    expect(mockTrackEvent).toHaveBeenCalledWith('click_predictions_compartilhar_palpite', {
      round: '12',
    })
    expect(mockTrackEvent).not.toHaveBeenCalledWith('share_invite', expect.anything())
  })

  it('no solo, o card leva o convite e conta como share_invite predictions_save_solo', async () => {
    const spy = vi.spyOn(shareImage, 'shareOrDownloadImage').mockResolvedValue('shared')
    renderShare({ soloInviteCode: 'ABCD-EF23' })

    expect(screen.getByRole('region', { name: 'Palpite salvo' })).toHaveTextContent(
      'Manda o card e chama a galera',
    )
    expect(screen.getByRole('button', { name: 'WhatsApp' })).toBeInTheDocument()
    share()

    await waitFor(() =>
      expect(mockTrackEvent).toHaveBeenCalledWith('share_invite', {
        method: 'native',
        context: 'predictions_save_solo',
      }),
    )
    expect(spy.mock.calls[0][2]).toContain('/convite/ABCD-EF23')
  })

  it('no solo, o WhatsApp de convite segue no funil first_prediction_solo', async () => {
    renderShare({ soloInviteCode: 'ABCD-EF23' })
    fireEvent.click(screen.getByRole('button', { name: 'WhatsApp' }))
    await waitFor(() => expect(window.open).toHaveBeenCalled())
    expect(mockTrackEvent).toHaveBeenCalledWith('share_invite', {
      method: 'whatsapp',
      context: 'first_prediction_solo',
    })
  })

  it('no desktop baixa a imagem e copia o texto com o link', async () => {
    vi.spyOn(shareImage, 'shareOrDownloadImage').mockResolvedValue('downloaded')
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    renderShare({ shareLink: 'https://palpitae.com.br/grupo/abc' })
    share()

    expect(await screen.findByText('Imagem baixada e link copiado')).toBeInTheDocument()
    expect(writeText.mock.calls[0][0]).toContain('https://palpitae.com.br/grupo/abc')
    expect(mockTrackEvent).toHaveBeenCalledWith('share_round_picks', {
      method: 'copy_link',
      context: 'predictions_save',
    })
  })

  it('sem link, só baixa', async () => {
    vi.spyOn(shareImage, 'shareOrDownloadImage').mockResolvedValue('downloaded')
    renderShare()
    share()
    expect(await screen.findByText('Imagem baixada')).toBeInTheDocument()
    expect(mockTrackEvent).toHaveBeenCalledWith('share_round_picks', {
      method: 'download',
      context: 'predictions_save',
    })
  })

  it('cancelar o menu não registra compartilhamento', async () => {
    const spy = vi.spyOn(shareImage, 'shareOrDownloadImage').mockResolvedValue('cancelled')
    renderShare({ soloInviteCode: 'ABCD-EF23' })
    share()
    await waitFor(() => expect(spy).toHaveBeenCalled())
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Compartilhar palpite' })).toBeEnabled(),
    )
    expect(mockTrackEvent).not.toHaveBeenCalledWith('share_round_picks', expect.anything())
    expect(mockTrackEvent).not.toHaveBeenCalledWith('share_invite', expect.anything())
  })

  it('sem canvas avisa que não deu para gerar a imagem', async () => {
    vi.mocked(card.renderRoundPicksShareCardBlob).mockResolvedValue(null)
    renderShare()
    share()
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Não foi possível gerar a imagem neste navegador.',
    )
  })

  describe('acordeon', () => {
    const toggle = () => screen.getByRole('button', { name: /^Palpite salvo/ })
    const body = () => document.getElementById(toggle().getAttribute('aria-controls') ?? '')

    it('nasce fechado, com o compartilhar e o convite a um toque no cabeçalho', async () => {
      const spy = vi.spyOn(shareImage, 'shareOrDownloadImage').mockResolvedValue('shared')
      renderShare({ soloInviteCode: 'ABCD-EF23' })
      expect(toggle()).toHaveAttribute('aria-expanded', 'false')
      expect(body()).toHaveAttribute('data-collapsed', 'true')
      expect(body()).not.toContainElement(screen.getByRole('button', { name: 'WhatsApp' }))
      expect(screen.getByRole('button', { name: 'WhatsApp' })).toBeInTheDocument()

      share()
      await waitFor(() => expect(spy).toHaveBeenCalled())
      expect(toggle()).toHaveAttribute('aria-expanded', 'false')
      expect(card.renderRoundPicksShareCardBlob).toHaveBeenCalledTimes(1)
    })

    it('abrir mostra a prévia do card e registra a expansão', async () => {
      const createObjectURL = vi.fn(() => 'blob:previa')
      const revokeObjectURL = vi.fn()
      const original = { createObjectURL: URL.createObjectURL, revokeObjectURL: URL.revokeObjectURL }
      Object.assign(URL, { createObjectURL, revokeObjectURL })
      onTestFinished(() => {
        Object.assign(URL, original)
      })
      const { unmount } = renderShare()

      fireEvent.click(toggle())
      expect(toggle()).toHaveAttribute('aria-expanded', 'true')
      expect(
        await screen.findByRole('img', { name: 'Prévia do card com os seus palpites' }),
      ).toHaveAttribute('src', 'blob:previa')
      expect(mockTrackEvent).toHaveBeenCalledWith('click_predictions_palpite_salvo_expandir', {
        expanded: 1,
      })

      fireEvent.click(toggle())
      fireEvent.click(toggle())
      expect(card.renderRoundPicksShareCardBlob).toHaveBeenCalledTimes(1)
      unmount()
      expect(revokeObjectURL).toHaveBeenCalledWith('blob:previa')
    })
  })
})
