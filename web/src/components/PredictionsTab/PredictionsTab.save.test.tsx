import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { draftStorageKey } from '../../lib/predictionDraftStorage'
import { CONNECTION_ERROR } from '../../lib/api'
import { formatDayHeading } from '../../lib/matchTime'
import { resetReplicateStatus } from '../../lib/replicateStatus'
import { UNEXPECTED_RESPONSE } from '../../lib/responseShape'
import { createTestQueryClient, renderWithQuery as render } from '../../test-utils'
import { makeMatch } from '../matchFixtures'
import type { Match, Prediction } from '../MatchCard/types'
import PredictionsTab from './PredictionsTab'

vi.mock('../../analytics/ga', () => ({ trackEvent: vi.fn() }))

afterEach(() => {
  vi.useRealTimers()
  localStorage.clear()
  resetReplicateStatus()
  vi.restoreAllMocks()
})

const KEY = draftStorageKey('u1', 'g1')
const m1 = makeMatch({ id: 'm1', home_team_name: 'Flamengo', away_team_name: 'Palmeiras' })
const m2 = makeMatch({ id: 'm2', home_team_name: 'Corinthians', away_team_name: 'Bahia' })

function savedPick(matchId: string, home = 1, away = 0): Prediction {
  return {
    id: `p-${matchId}`,
    match_id: matchId,
    predicted_home_score: home,
    predicted_away_score: away,
    points_awarded: 0,
    locked: 0,
    updated_at: '',
  }
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
const bulkOk = (saved: string[], locked: string[] = []) => json({ ok: true, saved, locked })

type Put = {
  path: string
  body: { predictions?: { match_id: string }[]; match_id?: string }
  signal?: AbortSignal
  respond: (res: Response) => Promise<void>
  fail: () => Promise<void>
}

function setupApi(
  matches: Match[],
  predictions: Prediction[] = [],
  { siblings = [] as object[] } = {},
) {
  const puts: Put[] = []
  const replicated: { match_ids: string[] }[] = []
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
    const u = url.toString()
    if (u.includes('/matches')) return json({ matches, default_round: '1' })
    if (u.includes('/predictions/replicate')) {
      replicated.push(JSON.parse(init!.body as string) as { match_ids: string[] })
      return json({
        groups: [{ group_id: 'g2', saved: 1, replaced: 0 }],
        skipped_groups: [],
        locked_matches: [],
        missing_matches: [],
      })
    }
    if (init?.method === 'PUT') {
      return new Promise<Response>((resolve, reject) => {
        const abort = () => reject(new DOMException('aborted', 'AbortError'))
        init.signal?.addEventListener('abort', abort)
        puts.push({
          path: new URL(u, 'http://x').pathname,
          body: JSON.parse(init.body as string) as Put['body'],
          signal: init.signal ?? undefined,
          respond: (res) => act(async () => resolve(res)),
          fail: () => act(async () => reject(new TypeError('Failed to fetch'))),
        })
      })
    }
    if (u.includes('/predictions')) return json({ predictions })
    if (u.includes('/groups')) return json({ groups: siblings })
    throw new Error(`Unexpected fetch: ${u}`)
  })
  return { puts, replicated }
}

function renderTab(
  props: {
    pointsExact?: number
    isOwner?: boolean
    memberCount?: number
    inviteCode?: string | null
    groupName?: string
  } = {},
  queryClient = createTestQueryClient(),
) {
  return render(<PredictionsTab groupId="g1" competitionId="c1" userId="u1" {...props} />, {
    queryClient,
  })
}

const game = (home: string) => screen.getByRole('group', { name: new RegExp(`^${home} contra`) })
const score = (team: string) => screen.getByLabelText(`Placar ${team}`)
const button = (name: string | RegExp) => screen.getByRole('button', { name })
const progress = () =>
  screen.getAllByRole('status').find((el) => /Faltam|Rodada completa/.test(el.textContent ?? ''))
const drawnChecks = (container: HTMLElement) => container.querySelectorAll('[data-just-saved]')
const storedScores = () =>
  Object.keys(
    (JSON.parse(localStorage.getItem(KEY) ?? '{"scores":{}}') as { scores: object }).scores,
  )

async function fillBoth(user = userEvent.setup()) {
  await screen.findByText('Flamengo')
  await user.click(button('Aumentar placar Flamengo'))
  await user.click(button('Diminuir placar Palmeiras'))
  await user.click(button('Aumentar placar Corinthians'))
  await user.click(button('Aumentar placar Bahia'))
  return user
}

async function startBulkSave() {
  const user = await fillBoth()
  await user.click(button('Salvar 2 palpites'))
  return user
}

describe('PredictionsTab – botão único de salvar', () => {
  it('não tem "Salvar" por jogo nem "Salvar todos"', async () => {
    setupApi([m1, m2])
    renderTab()
    await fillBoth()

    expect(screen.getAllByRole('button', { name: /salvar|atualizar|salvo/i })).toHaveLength(1)
    expect(screen.queryByRole('button', { name: /salvar todos/i })).not.toBeInTheDocument()
    expect(button('Salvar 2 palpites')).toBeEnabled()
  })

  it('sucesso total: nada diz "salvo" antes do ok, e depois dele diz "Tudo salvo"', async () => {
    const api = setupApi([m1, m2])
    const queryClient = createTestQueryClient()
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries')
    const { container } = renderTab({}, queryClient)
    await startBulkSave()

    expect(api.puts).toHaveLength(1)
    expect(api.puts[0].path).toMatch(/\/predictions\/bulk$/)
    expect(api.puts[0].body.predictions?.map((p) => p.match_id)).toEqual(['m1', 'm2'])
    expect(api.puts[0].body.predictions?.[0]).toMatchObject({
      expected: { revision: 0, home_team_id: m1.home_team_id, away_team_id: m1.away_team_id },
    })
    expect(button('Salvando...')).toBeDisabled()
    expect(screen.getByText('Salvando palpites...')).toHaveAttribute('aria-live', 'polite')
    expect(screen.queryByText('salvo')).not.toBeInTheDocument()
    expect(screen.queryByText(/Tudo salvo/)).not.toBeInTheDocument()
    expect(progress()).toHaveTextContent('Faltam 2')
    expect(game('Flamengo')).toHaveAttribute('aria-busy', 'true')
    expect(storedScores()).toEqual(['m1', 'm2'])
    expect(invalidate).not.toHaveBeenCalled()

    await api.puts[0].respond(bulkOk(['m1', 'm2']))

    expect(button('Tudo salvo')).toBeDisabled()
    expect(button('Tudo salvo')).toHaveClass('buttonSaved')
    expect(screen.getAllByText('salvo')).toHaveLength(2)
    expect(drawnChecks(container)).toHaveLength(3)
    expect(button('Tudo salvo').querySelector('[data-just-saved]')).not.toBeNull()
    expect(progress()).toHaveTextContent('Rodada completa')
    expect(score('Flamengo')).toHaveValue(1)
    expect(score('Corinthians')).toHaveValue(1)
    await waitFor(() => expect(localStorage.getItem(KEY)).toBeNull())
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['groups', 'list'], refetchType: 'none' })
  })

  it('após salvar, oferece compartilhar o palpite; no solo do dono, junto do convite', async () => {
    const api = setupApi([m1, m2])
    renderTab({ isOwner: true, memberCount: 1, inviteCode: 'ABCD-EF23', groupName: 'Os Craques' })
    await startBulkSave()
    expect(screen.queryByRole('region', { name: 'Palpite salvo' })).not.toBeInTheDocument()

    await api.puts[0].respond(bulkOk(['m1', 'm2']))

    const panel = screen.getByRole('region', { name: 'Palpite salvo' })
    expect(panel).toHaveTextContent('Manda o card e chama a galera')
    expect(within(panel).getByRole('button', { name: 'Compartilhar palpite' })).toBeInTheDocument()
    expect(within(panel).getByRole('button', { name: 'WhatsApp' })).toBeInTheDocument()

    const toggle = within(panel).getByRole('button', { name: /Palpite salvo/ })
    const bodyId = toggle.getAttribute('aria-controls')
    const body = bodyId ? document.getElementById(bodyId) : null
    expect(within(body as HTMLElement).queryByRole('button', { name: 'WhatsApp' })).toBeNull()
  })

  it('em grupo com mais membros, oferece só o card do palpite', async () => {
    const api = setupApi([m1, m2])
    renderTab({ isOwner: true, memberCount: 2, inviteCode: 'ABCD-EF23' })
    await startBulkSave()
    await api.puts[0].respond(bulkOk(['m1', 'm2']))

    const panel = screen.getByRole('region', { name: 'Palpite salvo' })
    expect(panel).toHaveTextContent('Manda pro grupo e começa a resenha')
    expect(within(panel).getByRole('button', { name: 'Compartilhar palpite' })).toBeInTheDocument()
    expect(within(panel).queryByRole('button', { name: 'WhatsApp' })).not.toBeInTheDocument()
  })

  it('montagem e volta à rodada não desenham o check', async () => {
    setupApi([m1, makeMatch({ id: 'x', round: '2' })], [savedPick('m1')])
    const user = userEvent.setup()
    const { container } = renderTab()
    await screen.findByText('Flamengo')
    expect(button('Tudo salvo')).not.toHaveClass('buttonSaved')
    expect(drawnChecks(container)).toHaveLength(0)

    await user.click(button('Próxima rodada'))
    await user.click(button('Rodada anterior'))
    expect(drawnChecks(container)).toHaveLength(0)
  })

  it.each([
    ['sem palpite nem rascunho', []],
    ['com parte dos jogos salva e nenhum envio', [savedPick('m1')]],
  ])('rodada %s diz "Nenhum palpite novo"', async (_name, saved) => {
    setupApi([m1, m2], saved)
    renderTab()
    await screen.findByText('Flamengo')

    expect(button('Nenhum palpite novo')).toBeDisabled()
    expect(screen.queryByText(/Tudo salvo/)).not.toBeInTheDocument()
  })

  it('envio parcial da rodada diz "Tudo salvo" com o check, que sai no fim do flash', async () => {
    const api = setupApi([m1, m2])
    renderTab()
    const user = userEvent.setup()
    await screen.findByText('Flamengo')
    await user.click(button('Aumentar placar Flamengo'))
    await user.click(button('Diminuir placar Palmeiras'))
    await user.click(button('Salvar 1 palpite'))
    await api.puts[0].respond(bulkOk(['m1']))

    const saved = button('Tudo salvo')
    expect(saved).toHaveClass('buttonSaved')
    expect(saved.querySelector('[data-just-saved]')).not.toBeNull()

    await waitFor(() => expect(saved).toHaveClass('buttonSettled'), { timeout: 4000 })
    expect(saved).not.toHaveClass('buttonSaved')
    expect(saved).toHaveAccessibleName('Tudo salvo')
    expect(saved.querySelector('svg')).toBeNull()

    await user.click(button('Aumentar placar Corinthians'))
    await user.click(button('Aumentar placar Bahia'))
    expect(button('Salvar 1 palpite')).not.toHaveClass('buttonSettled')
  })

  it('duplo toque envia uma vez só', async () => {
    const api = setupApi([m1, m2])
    renderTab()
    const user = await fillBoth()

    await user.dblClick(button('Salvar 2 palpites'))

    expect(api.puts).toHaveLength(1)
  })

  it('confirma a revisão e usa a nova versão na edição seguinte', async () => {
    const api = setupApi([m1], [{ ...savedPick('m1'), revision: 3, needs_review: 1 }])
    renderTab()
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Confirmar palpite' }))
    expect(api.puts[0].body).toMatchObject({
      expected: { revision: 3, home_team_id: m1.home_team_id, away_team_id: m1.away_team_id },
    })
    await api.puts[0].respond(json({ ok: true }))
    expect(screen.queryByText(/Um time mudou/)).toBeNull()
    await user.click(button('Aumentar placar Flamengo'))
    await user.click(button('Salvar 1 palpite'))
    expect(api.puts[1].body.predictions?.[0]).toMatchObject({ expected: { revision: 4 } })
    await api.puts[1].respond(bulkOk(['m1']))
  })

  it('sucesso parcial: o recusado volta ao salvo com o motivo junto ao jogo', async () => {
    const api = setupApi([m1, m2], [savedPick('m2', 2, 0)])
    renderTab()
    const user = userEvent.setup()
    await screen.findByText('Flamengo')
    await user.click(button('Aumentar placar Flamengo'))
    await user.click(button('Diminuir placar Palmeiras'))
    await user.click(button('Aumentar placar Bahia'))
    await user.click(button('Salvar 2 palpites'))

    await api.puts[0].respond(bulkOk(['m1'], ['m2']))

    expect(within(game('Flamengo')).getByText('salvo')).toBeInTheDocument()
    expect(score('Bahia')).toHaveValue(0)
    expect(
      within(game('Corinthians')).getByText('Jogo já bloqueado. Palpite não salvo.'),
    ).toBeInTheDocument()
    expect(within(game('Flamengo')).queryByText(/não salvo/)).not.toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent('1 palpite salvo.')
    expect(button('Nada a salvar')).toBeDisabled()
  })

  it.each<[string, (put: Put) => Promise<void>, string]>([
    ['erro de rede', (put) => put.fail(), CONNECTION_ERROR],
    ['500', (put) => put.respond(json({ error: 'Banco fora' }, 500)), 'Banco fora'],
    ['429', (put) => put.respond(json({ error: 'Limite diário' }, 429)), 'Limite diário'],
    ['401', (put) => put.respond(json({ error: 'Sessão expirada' }, 401)), 'Sessão expirada'],
    ['408', (put) => put.respond(json({ error: 'Tempo esgotado' }, 408)), 'Tempo esgotado'],
    ['403', (put) => put.respond(json({ error: 'Acesso negado' }, 403)), 'Acesso negado'],
    ['409', (put) => put.respond(json({ error: 'Jogo já começou' }, 409)), 'Jogo já começou'],
    ['422', (put) => put.respond(json({ error: 'Palpite inválido' }, 422)), 'Palpite inválido'],
    [
      '502 em HTML',
      (put) => put.respond(new Response('<html>', { status: 502 })),
      CONNECTION_ERROR,
    ],
    ['200 em HTML', (put) => put.respond(new Response('<html>')), CONNECTION_ERROR],
    ['200 fora do formato', (put) => put.respond(json({ ok: true })), UNEXPECTED_RESPONSE],
  ])('%s mantém o valor, o rascunho e mostra o erro no jogo', async (_name, answer, message) => {
    const api = setupApi([m1, m2])
    const queryClient = createTestQueryClient()
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries')
    renderTab({}, queryClient)
    const user = await startBulkSave()

    await answer(api.puts[0])

    expect(score('Flamengo')).toHaveValue(1)
    expect(score('Palmeiras')).toHaveValue(0)
    expect(score('Corinthians')).toHaveValue(1)
    expect(score('Bahia')).toHaveValue(1)
    expect(screen.getAllByText('não salvo')).toHaveLength(2)
    expect(within(game('Flamengo')).getByText(message)).toBeInTheDocument()
    expect(within(game('Corinthians')).getByText(message)).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent(message)
    expect(screen.queryByText(/Tudo salvo/)).not.toBeInTheDocument()
    expect(progress()).toHaveTextContent('Faltam 2')
    expect(storedScores()).toEqual(['m1', 'm2'])
    expect(invalidate).not.toHaveBeenCalled()

    await user.click(button('Salvar 2 palpites'))
    expect(within(game('Flamengo')).queryByText(message)).not.toBeInTheDocument()
    expect(within(game('Corinthians')).queryByText(message)).not.toBeInTheDocument()
    await api.puts[1].respond(bulkOk(['m1', 'm2']))
    expect(button('Tudo salvo')).toBeDisabled()
    expect(api.puts[1].body).toEqual(api.puts[0].body)
  })

  it('sem resposta em 10 s, vira erro de conexão e libera o botão', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const api = setupApi([m1, m2])
    renderTab()
    const user = await fillBoth(userEvent.setup({ advanceTimers: vi.advanceTimersByTime }))
    await user.click(button('Salvar 2 palpites'))

    await act(() => vi.advanceTimersByTimeAsync(10_000))

    expect(api.puts[0].signal?.aborted).toBe(true)
    expect(screen.getByRole('alert')).toHaveTextContent(CONNECTION_ERROR)
    expect(button('Salvar 2 palpites')).toBeEnabled()
    expect(score('Flamengo')).toHaveValue(1)
  })

  it('o erro sai do jogo quando ele é editado', async () => {
    const api = setupApi([m1, m2])
    renderTab()
    const user = await startBulkSave()
    await api.puts[0].fail()

    await user.click(button('Aumentar placar Flamengo'))

    expect(within(game('Flamengo')).queryByText(CONNECTION_ERROR)).not.toBeInTheDocument()
    expect(within(game('Corinthians')).getByText(CONNECTION_ERROR)).toBeInTheDocument()
  })

  it.each<[string, (put: Put) => Promise<void>]>([
    ['confirmado', (put) => put.respond(bulkOk(['m1', 'm2']))],
    ['recusado', (put) => put.respond(json({ error: 'Jogo já começou' }, 409))],
    ['com falha de rede', (put) => put.fail()],
  ])('o que foi digitado durante um envio %s não se perde', async (_name, answer) => {
    const api = setupApi([m1, m2])
    renderTab()
    const user = await startBulkSave()

    await user.click(button('Aumentar placar Flamengo'))
    await answer(api.puts[0])

    expect(score('Flamengo')).toHaveValue(2)
    expect(score('Palmeiras')).toHaveValue(0)
    expect(within(game('Flamengo')).getByText('não salvo')).toBeInTheDocument()
    expect(button(/^Salvar \d palpites?$/)).toBeEnabled()
    await waitFor(() => expect(storedScores()).toContain('m1'))
  })

  it('durante o envio, outra rodada não dispara um segundo lote', async () => {
    const api = setupApi([m1, m2, makeMatch({ id: 'x', round: '2' })])
    renderTab()
    const user = await startBulkSave()

    await user.click(button('Próxima rodada'))
    await user.click(button('Aumentar placar Brasil'))
    await user.click(button('Aumentar placar Argentina'))

    expect(button('Salvando...')).toBeDisabled()
    expect(api.puts).toHaveLength(1)
    await api.puts[0].respond(bulkOk(['m1', 'm2']))
    expect(button('Salvar 1 palpite')).toBeEnabled()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('sair da aba durante o envio não apaga o rascunho guardado', async () => {
    const api = setupApi([m1, m2])
    const first = renderTab()
    await startBulkSave()
    first.unmount()

    expect(storedScores()).toEqual(['m1', 'm2'])
    await api.puts[0].fail()
    expect(storedScores()).toEqual(['m1', 'm2'])

    renderTab()
    await screen.findByText('Flamengo')
    expect(button('Salvar 2 palpites')).toBeEnabled()
    expect(score('Flamengo')).toHaveValue(1)
  })

  it('jogo pela metade não deixa o botão dizer "Tudo salvo", e volta com o valor', async () => {
    setupApi([m1, makeMatch({ id: 'x', round: '2' })])
    const user = userEvent.setup()
    renderTab()
    await screen.findByText('Flamengo')

    await user.click(button('Aumentar placar Flamengo'))
    expect(button('Salvar palpites')).toBeDisabled()

    await user.click(button('Próxima rodada'))
    await user.click(button('Rodada anterior'))
    expect(score('Flamengo')).toHaveValue(1)
    expect(button('Salvar palpites')).toBeDisabled()
  })

  it('palpite salvo que passou a pedir pênalti não conta como "Tudo salvo"', async () => {
    const leg1 = makeMatch({ id: 'ida', tie_role: 'leg1' })
    const leg2 = makeMatch({
      id: 'volta',
      tie_role: 'leg2',
      leg1_match_id: 'ida',
      decides_on_penalties: true,
      home_team_name: 'Argentina',
      away_team_name: 'Brasil',
    })
    setupApi([leg1, leg2], [savedPick('ida', 2, 0), savedPick('volta', 2, 0)])
    renderTab()

    expect(await screen.findByText('falta pênalti')).toBeInTheDocument()
    expect(button('Salvar palpites')).toBeDisabled()
  })
})

describe('PredictionsTab – grupo só vencedor', () => {
  const outcome = (name: string) => within(game('Flamengo')).getByRole('radio', { name })

  async function tapHome() {
    const user = userEvent.setup()
    await screen.findByText('Flamengo')
    await user.click(outcome('Casa'))
    return user
  }

  it('salva no toque e só confirma depois do ok', async () => {
    const api = setupApi([m1])
    renderTab({ pointsExact: 0 })
    await tapHome()

    expect(api.puts[0].path).toMatch(/\/predictions$/)
    expect(button('Salvando...')).toBeDisabled()
    expect(screen.queryByText('salvo')).not.toBeInTheDocument()

    await api.puts[0].respond(json({ ok: true }))

    expect(screen.getByText('salvo')).toBeInTheDocument()
    expect(button('Tudo salvo')).toBeDisabled()
  })

  it('falha de rede mantém a escolha e o botão único reenvia', async () => {
    const api = setupApi([m1])
    renderTab({ pointsExact: 0 })
    const user = await tapHome()

    await api.puts[0].fail()

    expect(outcome('Casa')).toBeChecked()
    expect(within(game('Flamengo')).getByRole('alert')).toHaveTextContent(CONNECTION_ERROR)
    await user.click(button('Salvar 1 palpite'))
    await api.puts[1].respond(bulkOk(['m1']))
    expect(button('Tudo salvo')).toBeDisabled()
    expect(outcome('Casa')).toBeChecked()
  })

  it('recusa devolve a escolha ao palpite salvo', async () => {
    const api = setupApi([m1])
    renderTab({ pointsExact: 0 })
    await tapHome()

    await api.puts[0].respond(json({ error: 'Palpite bloqueado' }, 422))

    expect(outcome('Casa')).not.toBeChecked()
    expect(within(game('Flamengo')).getByRole('alert')).toHaveTextContent('Palpite bloqueado')
    expect(screen.getByText('sem palpite')).toBeInTheDocument()
    expect(button('Nada a salvar')).toBeDisabled()
  })

  it('toques seguidos abortam o anterior, replicam uma vez e recusam sobre o último confirmado', async () => {
    const api = setupApi([m1], [], {
      siblings: [{ id: 'g2', name: 'Bolão Alfa', competition_id: 'c1', points_exact: 0 }],
    })
    const queryClient = createTestQueryClient()
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries')
    renderTab({ pointsExact: 0 }, queryClient)
    const user = userEvent.setup()
    await user.click(await screen.findByLabelText(/Aplicar também em/))

    await user.click(outcome('Casa'))
    await user.click(outcome('Fora'))
    expect(api.puts).toHaveLength(2)
    expect(api.puts[0].signal?.aborted).toBe(true)
    expect(game('Flamengo')).toHaveAttribute('aria-busy', 'true')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()

    await api.puts[1].respond(json({ ok: true }))
    await waitFor(() => expect(api.replicated).toHaveLength(1))
    const invalidations = invalidate.mock.calls.length
    await api.puts[0].respond(json({ ok: true }))
    expect(api.replicated).toHaveLength(1)
    expect(invalidate.mock.calls).toHaveLength(invalidations)

    await user.click(outcome('Casa'))
    await api.puts[2].respond(json({ error: 'Jogo já começou' }, 422))
    expect(outcome('Fora')).toBeChecked()
    expect(within(game('Flamengo')).getByRole('alert')).toHaveTextContent('Jogo já começou')
  })
})

describe('PredictionsTab – lista por dia', () => {
  it('abre um bloco por dia e separa o adiado em "Data a definir"', async () => {
    const day = 24 * 3_600_000
    const soon = new Date(Date.now() + 3 * day).toISOString()
    const later = new Date(Date.now() + 4 * day).toISOString()
    setupApi([
      { ...m1, start_time: soon },
      { ...m2, start_time: later },
      makeMatch({ id: 'x', postponed: 1, start_time: new Date(Date.now() - day).toISOString() }),
    ])
    renderTab()
    await screen.findByText('Flamengo')

    expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual([
      formatDayHeading(soon, Date.now()),
      formatDayHeading(later, Date.now()),
      'Data a definir',
    ])
  })
})
