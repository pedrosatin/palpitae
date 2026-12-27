import { fireEvent, screen } from '@testing-library/react'
import { renderWithQuery as render } from '../../test-utils'
import userEvent from '@testing-library/user-event'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import * as ga from '../../analytics/ga'
import MatchCard from './MatchCard'
import { OUTCOMES, teamShortName, type Match, type Prediction } from './types'

vi.mock('../../analytics/ga', () => ({ trackEvent: vi.fn() }))
const mockTrackEvent = vi.mocked(ga.trackEvent)

function makeMatch(overrides: Partial<Match> = {}): Match {
  return {
    id: 'match-1',
    start_time: new Date(Date.now() + 3_600_000).toISOString(),
    status: 'scheduled',
    home_score: null,
    away_score: null,
    phase: 'group',
    round: '1',
    round_label: 'Rodada 1',
    group_name: null,
    home_team_id: 'ht-1',
    home_team_name: 'Brasil',
    home_team_short_name: 'BRA',
    home_team_logo: '/bra.png',
    away_team_id: 'at-1',
    away_team_name: 'Argentina',
    away_team_short_name: 'ARG',
    away_team_logo: '/arg.png',
    ...overrides,
  }
}

function makePrediction(overrides: Partial<Prediction> = {}): Prediction {
  return {
    id: 'pred-1',
    match_id: 'match-1',
    predicted_home_score: 1,
    predicted_away_score: 2,
    points_awarded: 0,
    locked: 0,
    updated_at: '2026-01-01T00:00:00Z',
    ...overrides,
  }
}

function renderCard(
  match: Match,
  prediction: Prediction | undefined,
  extras: Partial<Parameters<typeof MatchCard>[0]> = {},
) {
  return render(<MatchCard {...extras} match={match} prediction={prediction} />)
}

describe('MatchCard – estado do palpite', () => {
  it('jogo sem palpite começa com os campos vazios e o rótulo "sem palpite"', () => {
    renderCard(makeMatch(), undefined)

    const homeInput = screen.getByRole('spinbutton', {
      name: /Placar Brasil/i,
    }) as HTMLInputElement
    const awayInput = screen.getByRole('spinbutton', {
      name: /Placar Argentina/i,
    }) as HTMLInputElement

    expect(homeInput.value).toBe('')
    expect(awayInput.value).toBe('')
    expect(homeInput).toHaveAttribute('placeholder', '–')
    expect(screen.getByText('sem palpite')).toBeInTheDocument()
  })

  it('não tem botão de salvar no jogo', () => {
    renderCard(makeMatch(), makePrediction())

    expect(screen.queryByRole('button', { name: /^(Salvar|Atualizar|Salvo)/ })).toBeNull()
  })

  it('o leitor de tela ouve o jogo e o estado juntos', () => {
    renderCard(makeMatch(), undefined)

    expect(
      screen.getByRole('group', { name: 'Brasil contra Argentina, sem palpite' }),
    ).toBeInTheDocument()
  })

  it('um placar preenchido já conta como "não salvo"', async () => {
    renderCard(makeMatch(), undefined)

    await userEvent.click(screen.getByRole('button', { name: /Aumentar placar Brasil/i }))

    expect(screen.getByText('não salvo')).toBeInTheDocument()
    expect(screen.queryByText('sem palpite')).not.toBeInTheDocument()
  })

  it('palpite salvo mostra "salvo" com a marca, sem desenhar o check na montagem', () => {
    renderCard(makeMatch(), makePrediction(), { confirmedSeq: 3 })

    const status = screen.getByText('salvo')
    expect(status.querySelector('svg')).not.toBeNull()
    expect(status.querySelector('[data-just-saved]')).toBeNull()
    expect(
      screen.getByRole('group', { name: 'Brasil contra Argentina, salvo' }),
    ).toBeInTheDocument()
  })

  it('só desenha o check quando chega uma confirmação com o jogo na tela', () => {
    const match = makeMatch()
    const { rerender } = renderCard(match, undefined)

    rerender(<MatchCard match={match} prediction={makePrediction()} confirmedSeq={1} />)

    expect(screen.getByText('salvo').querySelector('[data-just-saved]')).not.toBeNull()
  })

  it('com envio pendente continua "não salvo" e sem a marca', () => {
    renderCard(makeMatch(), makePrediction(), { savePending: true })

    expect(screen.getByText('não salvo')).toBeInTheDocument()
    expect(screen.queryByText('salvo')).not.toBeInTheDocument()
    expect(screen.getByRole('group')).toHaveAttribute('aria-busy', 'true')
  })

  it('alterar o placar salvo muda o rótulo para "não salvo"', async () => {
    renderCard(makeMatch(), makePrediction())

    await userEvent.click(screen.getByRole('button', { name: /Aumentar placar Brasil/i }))

    expect(screen.queryByText('salvo')).not.toBeInTheDocument()
    expect(
      screen.getByRole('group', { name: 'Brasil contra Argentina, não salvo' }),
    ).toBeInTheDocument()
  })

  it('voltar ao placar salvo mostra "salvo" de novo', async () => {
    renderCard(makeMatch(), makePrediction())

    await userEvent.click(screen.getByRole('button', { name: /Aumentar placar Brasil/i }))
    await userEvent.click(screen.getByRole('button', { name: /Diminuir placar Brasil/i }))

    expect(screen.getByText('salvo')).toBeInTheDocument()
  })

  it('apagar um campo do palpite salvo conta como alteração', async () => {
    renderCard(makeMatch(), makePrediction())

    await userEvent.clear(screen.getByRole('spinbutton', { name: 'Placar Brasil' }))

    expect(screen.getByText('não salvo')).toBeInTheDocument()
  })

  it('jogo bloqueado não mostra o estado de jogo aberto', () => {
    renderCard(makeMatch(), makePrediction({ locked: 1 }))

    expect(screen.queryByText('salvo')).not.toBeInTheDocument()
    expect(screen.queryByText('sem palpite')).not.toBeInTheDocument()
    expect(
      screen.getByRole('group', { name: 'Brasil contra Argentina, bloqueado' }),
    ).toBeInTheDocument()
  })

  it('modo só vencedor também mostra o estado', () => {
    renderCard(makeMatch(), undefined, { outcomeOnly: true })

    expect(screen.getByText('sem palpite')).toBeInTheDocument()
  })
})

describe('MatchCard – data do jogo', () => {
  it('mostra só a hora de Brasília, porque o dia fica no título do bloco', () => {
    renderCard(makeMatch({ start_time: '2026-11-14T21:30:00Z', postponed: 0 }), undefined, {
      now: Date.parse('2026-11-14T12:00:00Z'),
    })

    expect(screen.getByText('18:30')).toBeInTheDocument()
    expect(screen.queryByText(/14\/11/)).not.toBeInTheDocument()
  })
})

describe('MatchCard – Stepper "+"', () => {
  it('increments from 0 to 1 when "+" is clicked', async () => {
    renderCard(makeMatch(), undefined)

    await userEvent.click(screen.getByRole('button', { name: /Aumentar placar Brasil/i }))

    const input = screen.getByRole('spinbutton', {
      name: /Placar Brasil/i,
    }) as HTMLInputElement
    expect(input.value).toBe('1')
  })

  it('does not exceed 99 when "+" is clicked at the maximum', async () => {
    renderCard(makeMatch(), makePrediction({ predicted_home_score: 99, predicted_away_score: 0 }))

    await userEvent.click(screen.getByRole('button', { name: /Aumentar placar Brasil/i }))

    const input = screen.getByRole('spinbutton', {
      name: /Placar Brasil/i,
    }) as HTMLInputElement
    expect(input.value).toBe('99')
  })

  it('leva um campo vazio a 1 quando "+" é clicado', async () => {
    renderCard(makeMatch(), undefined)

    const input = screen.getByRole('spinbutton', {
      name: /Placar Brasil/i,
    }) as HTMLInputElement
    expect(input.value).toBe('')

    await userEvent.click(screen.getByRole('button', { name: /Aumentar placar Brasil/i }))

    expect(input.value).toBe('1')
    expect(screen.getByRole('spinbutton', { name: /Placar Argentina/i })).toHaveValue(null)
  })
})

describe('MatchCard – Stepper "−"', () => {
  it('decrements from 2 to 1 when "−" is clicked', async () => {
    renderCard(makeMatch(), makePrediction({ predicted_home_score: 2, predicted_away_score: 0 }))

    await userEvent.click(screen.getByRole('button', { name: /Diminuir placar Brasil/i }))

    const input = screen.getByRole('spinbutton', {
      name: /Placar Brasil/i,
    }) as HTMLInputElement
    expect(input.value).toBe('1')
  })

  it('does not go below 0 when "−" is clicked at the minimum', async () => {
    renderCard(makeMatch(), makePrediction({ predicted_home_score: 0, predicted_away_score: 0 }))

    await userEvent.click(screen.getByRole('button', { name: /Diminuir placar Brasil/i }))

    const input = screen.getByRole('spinbutton', {
      name: /Placar Brasil/i,
    }) as HTMLInputElement
    expect(input.value).toBe('0')
  })

  it('leva um campo vazio a 0 quando "−" é clicado', async () => {
    renderCard(makeMatch(), undefined)

    const input = screen.getByRole('spinbutton', {
      name: /Placar Brasil/i,
    }) as HTMLInputElement
    expect(input.value).toBe('')

    await userEvent.click(screen.getByRole('button', { name: /Diminuir placar Brasil/i }))

    expect(input.value).toBe('0')
  })
})

describe('MatchCard – outcome-only (1X2) mode', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    mockTrackEvent.mockClear()
  })

  it('renders Casa/Empate/Fora buttons instead of score inputs', () => {
    renderCard(makeMatch(), undefined, { outcomeOnly: true })

    expect(screen.getByRole('radio', { name: 'Casa' })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: 'Empate' })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: 'Fora' })).toBeInTheDocument()
    expect(screen.queryByRole('spinbutton', { name: /Placar Brasil/i })).not.toBeInTheDocument()
  })

  it('saves (1,0) and tracks the outcome when "Casa" is clicked', async () => {
    const onSave = vi.fn()
    renderCard(makeMatch(), undefined, { outcomeOnly: true, onSave })

    await userEvent.click(screen.getByRole('radio', { name: 'Casa' }))

    expect(mockTrackEvent).toHaveBeenCalledWith('click_matchcard_resultado', {
      match_id: 'match-1',
      outcome: 'home',
    })
    expect(onSave).toHaveBeenCalledWith('match-1', 1, 0, null)
  })

  it('não reenvia a mesma opção enquanto o envio está pendente', async () => {
    const onSave = vi.fn()
    const match = makeMatch()
    const { rerender } = renderCard(match, undefined, { outcomeOnly: true, onSave })
    await userEvent.click(screen.getByRole('radio', { name: 'Casa' }))

    rerender(
      <MatchCard match={match} prediction={undefined} outcomeOnly onSave={onSave} savePending />,
    )
    await userEvent.click(screen.getByRole('radio', { name: 'Casa' }))
    expect(onSave).toHaveBeenCalledTimes(1)

    rerender(<MatchCard match={match} prediction={undefined} outcomeOnly onSave={onSave} />)
    await userEvent.click(screen.getByRole('radio', { name: 'Casa' }))
    expect(onSave).toHaveBeenCalledTimes(2)
  })

  it('jogo travado mostra o palpite salvo, nunca a escolha que não foi enviada', () => {
    renderCard(
      makeMatch({ status: 'live', home_score: 0, away_score: 0 }),
      makePrediction({ predicted_home_score: 0, predicted_away_score: 1 }),
      { outcomeOnly: true, draft: { home: '1', away: '0' }, hasDraft: true },
    )

    expect(screen.getByText('Fora')).toBeInTheDocument()
    expect(screen.queryByText('Casa')).not.toBeInTheDocument()
  })

  it('marks the button matching the existing prediction as active', () => {
    renderCard(makeMatch(), makePrediction({ predicted_home_score: 0, predicted_away_score: 1 }), {
      outcomeOnly: true,
    })

    expect(screen.getByRole('radio', { name: 'Fora' })).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByRole('radio', { name: 'Casa' })).toHaveAttribute('aria-checked', 'false')
  })

  it('shows the outcome label (not a score) for a locked prediction', () => {
    renderCard(
      makeMatch(),
      makePrediction({ predicted_home_score: 2, predicted_away_score: 0, locked: 1 }),
      { outcomeOnly: true },
    )

    expect(screen.getByText('seu palpite')).toBeInTheDocument()
    expect(screen.getByText('Casa')).toBeInTheDocument()
  })
})

describe('MatchCard – Locked state', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  it('hides the steppers and input row when prediction.locked = 1', () => {
    renderCard(makeMatch(), makePrediction({ locked: 1 }))

    expect(
      screen.queryByRole('button', { name: /Aumentar placar Brasil/i }),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: /Diminuir placar Brasil/i }),
    ).not.toBeInTheDocument()
    expect(screen.getByText('seu palpite')).toBeInTheDocument()
  })

  it('hides the steppers and input row when match start_time has already passed', () => {
    const pastMatch = makeMatch({
      start_time: new Date(Date.now() - 3_600_000).toISOString(),
    })
    renderCard(pastMatch, undefined)

    expect(
      screen.queryByRole('button', { name: /Aumentar placar Brasil/i }),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: /Diminuir placar Brasil/i }),
    ).not.toBeInTheDocument()
    expect(screen.getByText('fechado, sem palpite')).toBeInTheDocument()
  })
})

describe('MatchCard – penalty shootout pick', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    mockTrackEvent.mockClear()
  })

  const penaltyMatch = () => makeMatch({ decides_on_penalties: true })

  it('shows the penalty picker only while the score is a draw (score mode)', async () => {
    renderCard(penaltyMatch(), undefined)

    const label = 'Quem vence nos pênaltis?'
    expect(screen.queryByRole('radiogroup', { name: label })).not.toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: /Aumentar placar Brasil/i }))
    expect(screen.queryByRole('radiogroup', { name: label })).not.toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: /Aumentar placar Argentina/i }))
    expect(screen.getByRole('radiogroup', { name: label })).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: /Aumentar placar Brasil/i }))
    expect(screen.queryByRole('radiogroup', { name: label })).not.toBeInTheDocument()
  })

  it('mostra "falta pênalti" no empate até um vencedor ser escolhido', async () => {
    const onPenaltyDraftChange = vi.fn()
    renderCard(penaltyMatch(), undefined, { onPenaltyDraftChange })
    await userEvent.click(screen.getByRole('button', { name: /Aumentar placar Brasil/i }))
    await userEvent.click(screen.getByRole('button', { name: /Aumentar placar Argentina/i }))
    expect(screen.getByText('falta pênalti')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('radio', { name: 'BRA' }))

    expect(screen.getByText('não salvo')).toBeInTheDocument()
    expect(onPenaltyDraftChange).toHaveBeenLastCalledWith('match-1', 'home')
  })

  it('collapses to a chip once a winner is chosen and re-opens on click', async () => {
    renderCard(penaltyMatch(), undefined)
    const label = 'Quem vence nos pênaltis?'
    await userEvent.click(screen.getByRole('button', { name: /Aumentar placar Brasil/i }))
    await userEvent.click(screen.getByRole('button', { name: /Aumentar placar Argentina/i }))
    expect(screen.getByRole('radiogroup', { name: label })).toBeInTheDocument()

    await userEvent.click(screen.getByRole('radio', { name: 'BRA' }))
    expect(screen.queryByRole('radiogroup', { name: label })).not.toBeInTheDocument()
    const chip = screen.getByRole('button', { name: /trocar/i })
    expect(chip).toBeInTheDocument()

    await userEvent.click(chip)
    expect(screen.getByRole('radiogroup', { name: label })).toBeInTheDocument()
  })

  it('removes the penalty pick entirely when the score leaves a draw', async () => {
    renderCard(penaltyMatch(), undefined)
    const label = 'Quem vence nos pênaltis?'
    await userEvent.click(screen.getByRole('button', { name: /Aumentar placar Brasil/i }))
    await userEvent.click(screen.getByRole('button', { name: /Aumentar placar Argentina/i }))
    await userEvent.click(screen.getByRole('radio', { name: 'BRA' }))
    await userEvent.click(screen.getByRole('button', { name: /Aumentar placar Brasil/i }))
    expect(screen.queryByRole('radiogroup', { name: label })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /trocar/i })).not.toBeInTheDocument()
  })

  it('does not show the picker for a non-penalty match', async () => {
    renderCard(makeMatch({ decides_on_penalties: false }), undefined)
    await userEvent.click(screen.getByRole('button', { name: /Aumentar placar Brasil/i }))
    await userEvent.click(screen.getByRole('button', { name: /Aumentar placar Argentina/i }))
    expect(
      screen.queryByRole('radiogroup', { name: 'Quem vence nos pênaltis?' }),
    ).not.toBeInTheDocument()
  })

  it('outcome mode: clicking Empate waits for the penalty winner before persisting', async () => {
    const onSave = vi.fn()
    renderCard(penaltyMatch(), undefined, { outcomeOnly: true, onSave })

    await userEvent.click(screen.getByRole('radio', { name: 'Empate' }))
    expect(onSave).not.toHaveBeenCalled()
    expect(screen.getByRole('radiogroup', { name: 'Quem vence nos pênaltis?' })).toBeInTheDocument()

    await userEvent.click(screen.getByRole('radio', { name: 'ARG' }))
    expect(onSave).toHaveBeenCalledWith('match-1', 0, 0, 'away')
  })
})

describe('MatchCard – Finished state', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  it('shows the "encerrado" badge and final score', () => {
    const match = makeMatch({
      status: 'finished',
      home_score: 2,
      away_score: 1,
    })
    renderCard(match, makePrediction({ predicted_home_score: 0, predicted_away_score: 0 }))

    expect(screen.getByText('encerrado')).toBeInTheDocument()
    expect(screen.getByText('2')).toBeInTheDocument()
    expect(screen.getByText('1')).toBeInTheDocument()
  })

  it('renders total points including penalty bonus', () => {
    const match = makeMatch({
      status: 'finished',
      home_score: 1,
      away_score: 1,
      penalty_winner: 'home',
      home_penalty_goals: 4,
      away_penalty_goals: 3,
    })
    const prediction = makePrediction({
      points_awarded: 5,
      penalty_points: 2,
      locked: 1,
    })
    renderCard(match, prediction)

    expect(screen.getByText('7 pontos')).toBeInTheDocument()
    expect(screen.getByText('(+2 pênalti)')).toBeInTheDocument()
    expect(screen.getByText('(4-3 pênaltis)')).toBeInTheDocument()
  })
})

describe('MatchCard – Error state', () => {
  it('mostra o erro do envio junto ao jogo e anuncia quando é dele', () => {
    renderCard(makeMatch(), undefined, {
      saveError: { message: 'Database timeout', announce: true },
    })

    expect(screen.getByRole('alert')).toHaveTextContent('Database timeout')
  })

  it('no envio em lote mostra o erro sem repetir o anúncio em cada jogo', () => {
    renderCard(makeMatch(), undefined, {
      saveError: { message: 'Erro de conexão. Tente novamente.', announce: false },
    })

    expect(screen.getByText('Erro de conexão. Tente novamente.')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})

describe('MatchCard – Score inputs', () => {
  it('updates the score on typing', async () => {
    renderCard(makeMatch(), undefined)

    const homeInput = screen.getByRole('spinbutton', {
      name: /Placar Brasil/i,
    }) as HTMLInputElement
    const awayInput = screen.getByRole('spinbutton', {
      name: /Placar Argentina/i,
    }) as HTMLInputElement

    await userEvent.clear(homeInput)
    await userEvent.type(homeInput, '3')

    await userEvent.clear(awayInput)
    await userEvent.type(awayInput, '2')

    expect(homeInput.value).toBe('3')
    expect(awayInput.value).toBe('2')
  })
})

describe('MatchCard – resultado pendente (atraso de feed)', () => {
  const fourHoursAgo = new Date(Date.now() - 4 * 3_600_000).toISOString()
  const twoHoursAgo = new Date(Date.now() - 2 * 3_600_000).toISOString()

  it('mostra "resultado pendente" após kickoff + 3 h sem placar', () => {
    renderCard(
      makeMatch({ start_time: fourHoursAgo, status: 'scheduled', postponed: 0 }),
      undefined,
      { now: Date.now() },
    )

    expect(screen.getByText(/resultado pendente/i)).toBeInTheDocument()
    expect(screen.queryByText(/^bloqueado$/i)).not.toBeInTheDocument()
    expect(screen.getByRole('group').getAttribute('aria-label')).toMatch(/resultado pendente/)
  })

  it('não troca placar existente por resultado inventado', () => {
    renderCard(
      makeMatch({
        start_time: fourHoursAgo,
        status: 'live',
        postponed: 0,
        home_score: null,
        away_score: null,
      }),
      undefined,
      { now: Date.now() },
    )

    expect(screen.getByText(/resultado pendente/i)).toBeInTheDocument()
    expect(screen.getAllByText('–')).toHaveLength(2)
    expect(screen.queryByText(/^\d+$/)).not.toBeInTheDocument()
  })

  it('dentro da janela de 3 h continua só "bloqueado"', () => {
    renderCard(
      makeMatch({ start_time: twoHoursAgo, status: 'scheduled', postponed: 0 }),
      undefined,
      { now: Date.now() },
    )

    expect(screen.getByText(/bloqueado/i)).toBeInTheDocument()
    expect(screen.queryByText(/resultado pendente/i)).not.toBeInTheDocument()
  })

  it('adiado conhecido não vira resultado pendente', () => {
    renderCard(
      makeMatch({ start_time: fourHoursAgo, status: 'scheduled', postponed: 1 }),
      undefined,
      { now: Date.now() },
    )

    expect(screen.getByText(/adiado/i)).toBeInTheDocument()
    expect(screen.queryByText(/resultado pendente/i)).not.toBeInTheDocument()
  })
})

describe('MatchCard – jogo adiado (postponed)', () => {
  const pastStart = new Date(Date.now() - 86_400_000).toISOString()

  it('mostra "adiado" no lugar da hora original', () => {
    renderCard(makeMatch({ start_time: pastStart, postponed: 1 }), undefined)

    expect(screen.getByText('adiado')).toBeInTheDocument()
    expect(screen.queryByText(/^\d{2}:\d{2}$/)).not.toBeInTheDocument()
    expect(screen.queryByText(/bloqueado/i)).not.toBeInTheDocument()
  })

  it('mantém o palpite editável mesmo com start_time no passado', () => {
    renderCard(makeMatch({ start_time: pastStart, postponed: 1 }), undefined)

    const homeInput = screen.getByRole('spinbutton', { name: /Placar Brasil/i })
    expect(homeInput).not.toBeDisabled()
    expect(screen.getByText('sem palpite')).toBeInTheDocument()
  })

  it('sem a flag, o mesmo jogo no passado aparece como resultado pendente (controle)', () => {
    renderCard(makeMatch({ start_time: pastStart }), undefined)

    expect(screen.getByText(/resultado pendente/i)).toBeInTheDocument()
    expect(screen.queryByText(/adiado/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/^bloqueado$/i)).not.toBeInTheDocument()
  })

  it('jogo já encerrado ignora a flag e segue mostrando o resultado', () => {
    renderCard(
      makeMatch({ start_time: pastStart, status: 'finished', home_score: 2, away_score: 1 }),
      undefined,
    )

    expect(screen.getByText(/encerrado/i)).toBeInTheDocument()
    expect(screen.queryByText(/adiado/i)).not.toBeInTheDocument()
  })
})

describe('MatchCard – travamento igual ao da API', () => {
  const past = new Date(Date.now() - 86_400_000).toISOString()
  const future = new Date(Date.now() + 86_400_000).toISOString()
  const seenStarted = new Date(Date.now() - 3_600_000).toISOString()

  it.each<[string, Partial<Match>, Partial<Prediction> | undefined, boolean]>([
    ['agendado com horário futuro', { start_time: future }, undefined, true],
    ['agendado com horário vencido', { start_time: past }, undefined, false],
    ['adiado com o horário original vencido', { start_time: past, postponed: 1 }, undefined, true],
    [
      'adiado depois de o sync ver o início',
      { start_time: past, postponed: 1, locked_at: seenStarted },
      undefined,
      false,
    ],
    [
      'encerrado e marcado como adiado, sem locked_at',
      { start_time: past, postponed: 1, status: 'finished', home_score: 0, away_score: 0 },
      undefined,
      false,
    ],
    [
      'ao vivo com o relógio do aparelho antes do horário',
      { start_time: future, status: 'live' },
      undefined,
      false,
    ],
    [
      'remarcado para o futuro depois de o sync ver o início',
      { start_time: future, locked_at: seenStarted },
      undefined,
      false,
    ],
    [
      'adiado com o palpite travado numa busca anterior',
      { start_time: past, postponed: 1 },
      { locked: 1 },
      true,
    ],
  ])('%s', (_, matchOverrides, predictionOverrides, editable) => {
    renderCard(
      makeMatch(matchOverrides),
      predictionOverrides && makePrediction(predictionOverrides),
    )

    expect(screen.queryAllByRole('spinbutton')).toHaveLength(editable ? 2 : 0)
  })
})

describe('OUTCOMES', () => {
  it('preserves the expected mapping for home, draw, and away', () => {
    expect(OUTCOMES).toEqual({
      home: { home: 1, away: 0, label: 'Casa' },
      draw: { home: 0, away: 0, label: 'Empate' },
      away: { home: 0, away: 1, label: 'Fora' },
    })
  })
})

describe('teamShortName', () => {
  it('devolve a sigla do mandante ou visitante e null sem lado escolhido', () => {
    const match = makeMatch()
    expect(teamShortName(match, 'home')).toBe('BRA')
    expect(teamShortName(match, 'away')).toBe('ARG')
    expect(teamShortName(match, null)).toBeNull()
    expect(teamShortName(match, undefined)).toBeNull()
  })

  it('mostra classificado no card aberto e pênalti no card bloqueado', () => {
    const match = makeMatch({ tie_role: 'leg2', decides_on_penalties: true })
    const { rerender } = renderCard(match, makePrediction({ predicted_classified: 'home' }))
    expect(screen.getByText('classificado: BRA')).toBeInTheDocument()

    rerender(
      <MatchCard
        match={match}
        prediction={makePrediction({
          locked: 1,
          predicted_home_score: 1,
          predicted_away_score: 1,
          predicted_classified: 'away',
          predicted_penalty_winner: 'home',
        })}
      />,
    )
    expect(screen.getByText('classificado: ARG')).toBeInTheDocument()
    expect(screen.getByText('pênalti: BRA')).toBeInTheDocument()
  })
})

describe('MatchCard agregado de ida e volta', () => {
  it('exige o vencedor nos pênaltis na volta 2x0 depois de palpite 2x0 na ida', async () => {
    const onPenaltyDraftChange = vi.fn()
    renderCard(
      makeMatch({ tie_role: 'leg2', decides_on_penalties: true }),
      makePrediction({ predicted_home_score: 2, predicted_away_score: 0 }),
      {
        leg1Prediction: makePrediction({ predicted_home_score: 2, predicted_away_score: 0 }),
        onPenaltyDraftChange,
      },
    )
    expect(screen.getByRole('radiogroup', { name: 'Quem vence nos pênaltis?' })).toBeInTheDocument()
    expect(screen.getByText('falta pênalti')).toBeInTheDocument()
    expect(screen.queryByText('salvo')).not.toBeInTheDocument()
    expect(
      screen.getByRole('group', { name: 'Brasil contra Argentina, falta pênalti' }),
    ).toBeInTheDocument()
    await userEvent.click(screen.getByRole('radio', { name: 'BRA' }))
    expect(onPenaltyDraftChange).toHaveBeenCalledWith('match-1', 'home')
    expect(screen.getByText('não salvo')).toBeInTheDocument()
  })
  it('não oferece pênaltis para 0x0 na volta quando a ida foi 2x0', async () => {
    renderCard(makeMatch({ tie_role: 'leg2', decides_on_penalties: true }), undefined, {
      leg1Prediction: makePrediction({ predicted_home_score: 2, predicted_away_score: 0 }),
    })
    await userEvent.click(screen.getByRole('button', { name: /Diminuir placar Brasil/i }))
    await userEvent.click(screen.getByRole('button', { name: /Diminuir placar Argentina/i }))
    expect(
      screen.queryByRole('radiogroup', { name: 'Quem vence nos pênaltis?' }),
    ).not.toBeInTheDocument()
    expect(screen.getByText('não salvo')).toBeInTheDocument()
  })
  it('soma os três componentes e mostra o classificado previsto', () => {
    renderCard(
      makeMatch({ status: 'finished', start_time: '2020-01-01', tie_role: 'leg2' }),
      makePrediction({
        locked: 1,
        points_awarded: 3,
        penalty_points: 1,
        classified_points: 2,
        predicted_classified: 'away',
      }),
    )
    expect(screen.getByText(/6 pontos/)).toBeInTheDocument()
    expect(screen.getByText('classificado: ARG')).toBeInTheDocument()
  })
})

it('mantém o placar em edição quando apenas o classificado persistido muda', async () => {
  const match = makeMatch({ tie_role: 'leg2', decides_on_penalties: true })
  const prediction = makePrediction({
    predicted_home_score: 1,
    predicted_away_score: 0,
    predicted_classified: 'away',
  })
  const props = { match, prediction }
  const { rerender } = render(<MatchCard {...props} />)
  const user = userEvent.setup()
  const input = screen.getByRole('spinbutton', { name: 'Placar Brasil' })
  await user.clear(input)
  await user.type(input, '3')
  rerender(<MatchCard {...props} prediction={{ ...prediction, predicted_classified: 'home' }} />)
  expect(input).toHaveValue(3)
})

it('permite escolher pênaltis no rascunho com a ida pendente', async () => {
  const onPenaltyDraftChange = vi.fn()
  const onSave = vi.fn()
  renderCard(
    makeMatch({ tie_role: 'leg2', decides_on_penalties: true }),
    makePrediction({ predicted_home_score: 2, predicted_away_score: 0 }),
    {
      leg1Prediction: makePrediction({ predicted_home_score: 2, predicted_away_score: 0 }),
      leg1Pending: true,
      onPenaltyDraftChange,
      onSave,
    },
  )
  await userEvent.click(screen.getByRole('radio', { name: 'BRA' }))
  expect(onPenaltyDraftChange).toHaveBeenCalledWith('match-1', 'home')
  expect(onSave).not.toHaveBeenCalled()
})

it('mostra a escolha de resultado em edição na volta quando a ida aguarda salvar', async () => {
  const onDraftChange = vi.fn()
  const onSave = vi.fn()
  renderCard(
    makeMatch({ tie_role: 'leg2', decides_on_penalties: true }),
    makePrediction({ predicted_home_score: 0, predicted_away_score: 1 }),
    {
      leg1Prediction: makePrediction({ predicted_home_score: 1, predicted_away_score: 0 }),
      outcomeOnly: true,
      leg1Pending: true,
      onDraftChange,
      onSave,
    },
  )
  await userEvent.click(screen.getByRole('radio', { name: 'Casa' }))
  expect(onDraftChange).toHaveBeenCalledWith('match-1', '1', '0')
  expect(screen.getByRole('radio', { name: 'Casa' })).toHaveAttribute('aria-checked', 'true')
  expect(screen.getByRole('radiogroup', { name: 'Quem vence nos pênaltis?' })).toBeInTheDocument()
  expect(screen.getByText(/A ida e a volta são salvas juntas/)).toBeInTheDocument()
  expect(onSave).not.toHaveBeenCalled()
})

describe('MatchCard placar da ida e agregado', () => {
  const leg1 = makeMatch({
    id: 'leg1',
    tie_role: 'leg1',
    status: 'finished',
    start_time: '2020-01-01T00:00:00Z',
    home_team_name: 'Argentina',
    away_team_name: 'Brasil',
    home_score: 1,
    away_score: 0,
  })
  const leg2 = makeMatch({ tie_role: 'leg2', leg1_match_id: 'leg1' })

  function renderLeg2(overrides: Partial<Match>, props: Partial<Parameters<typeof MatchCard>[0]>) {
    return render(<MatchCard match={{ ...leg2, ...overrides }} prediction={undefined} {...props} />)
  }

  it('mostra o placar real da ida na volta ainda aberta', () => {
    renderLeg2({}, { leg1Match: leg1 })
    expect(screen.getByText('Ida: Argentina 1 × 0 Brasil')).toBeInTheDocument()
    expect(screen.queryByText(/^Agregado/)).not.toBeInTheDocument()
  })

  it('mostra o agregado previsto quando a ida foi palpitada e a volta está completa', async () => {
    renderLeg2(
      {},
      { leg1Prediction: makePrediction({ predicted_home_score: 2, predicted_away_score: 0 }) },
    )
    expect(screen.queryByText(/Agregado previsto/)).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /Aumentar placar Brasil/i }))
    await userEvent.click(screen.getByRole('button', { name: /Aumentar placar Argentina/i }))
    expect(screen.getByText('Agregado previsto 1 × 3')).toBeInTheDocument()
  })

  it('não mostra nada novo com a ida sem resultado', () => {
    renderLeg2(
      {},
      { leg1Match: { ...leg1, status: 'scheduled', home_score: null, away_score: null } },
    )
    expect(screen.queryByText(/^Ida:/)).not.toBeInTheDocument()
    expect(screen.queryByText(/Agregado/)).not.toBeInTheDocument()
  })

  it('não mostra nada no jogo de ida nem no jogo único', () => {
    renderCard(makeMatch({ tie_role: 'leg1' }), undefined)
    renderCard(makeMatch({ tie_role: 'single' }), undefined)
    expect(screen.queryByText(/^Ida:/)).not.toBeInTheDocument()
    expect(screen.queryByText(/Agregado/)).not.toBeInTheDocument()
  })

  it('mostra o agregado e quem avançou na volta encerrada', () => {
    renderLeg2(
      { status: 'finished', start_time: '2020-02-01T00:00:00Z', home_score: 1, away_score: 1 },
      { leg1Match: leg1 },
    )
    expect(screen.getByText('Ida: Argentina 1 × 0 Brasil')).toBeInTheDocument()
    expect(screen.getByText('Agregado 1 × 2, Argentina avançou')).toBeInTheDocument()
  })

  it('diz que o classificado saiu nos pênaltis', () => {
    renderLeg2(
      {
        status: 'finished',
        start_time: '2020-02-01T00:00:00Z',
        home_score: 1,
        away_score: 0,
        penalty_winner: 'home',
        home_penalty_goals: 4,
        away_penalty_goals: 3,
      },
      { leg1Match: leg1 },
    )
    expect(screen.getByText('Agregado 1 × 1, Brasil avançou nos pênaltis')).toBeInTheDocument()
  })
})

describe('MatchCard – fallback do escudo', () => {
  it('troca o escudo quebrado pela sigla quando a imagem falha', () => {
    const match = makeMatch({
      home_team_logo: '/escudo-inexistente.png',
      home_team_short_name: 'BMG',
    })
    renderCard(match, undefined)

    const img = screen.getByRole('img', { name: 'BMG' })
    fireEvent.error(img)

    expect(screen.queryByRole('img', { name: 'BMG' })).not.toBeInTheDocument()
    const fallback = screen.getByText('BMG')
    expect(fallback).toBeInTheDocument()
    expect(fallback).toHaveAttribute('aria-hidden', 'true')
  })

  it('mostra o fallback direto quando a URL do escudo está vazia', () => {
    const match = makeMatch({
      away_team_logo: '',
      away_team_short_name: 'SHW',
    })
    renderCard(match, undefined)

    expect(screen.queryByRole('img', { name: 'SHW' })).not.toBeInTheDocument()
    expect(screen.getByText('SHW')).toHaveAttribute('aria-hidden', 'true')
  })

  it('volta a tentar carregar a imagem quando a URL muda depois da falha', () => {
    const match = makeMatch({
      away_team_logo: '/quebrado.png',
      away_team_short_name: 'WOL',
    })
    const { rerender } = renderCard(match, undefined)

    fireEvent.error(screen.getByRole('img', { name: 'WOL' }))
    expect(screen.queryByRole('img', { name: 'WOL' })).not.toBeInTheDocument()

    rerender(
      <MatchCard
        match={makeMatch({ away_team_logo: '/valido.png', away_team_short_name: 'WOL' })}
        prediction={undefined}
      />,
    )

    expect(screen.getByRole('img', { name: 'WOL' })).toHaveAttribute('src', '/valido.png')
  })
})

describe('MatchCard – marca do jogo em dobro', () => {
  it('a marca que já vem com o card não anima a entrada', () => {
    renderCard(makeMatch(), undefined, { doubleMatch: { locked: false } })
    expect(screen.getByText('×2')).not.toHaveClass('doubleMarkEnter')
  })

  it('a marca que chega depois do card entra com a transição', () => {
    const match = makeMatch()
    const { rerender } = renderCard(match, undefined)
    expect(screen.queryByText('×2')).toBeNull()

    rerender(<MatchCard match={match} prediction={undefined} doubleMatch={{ locked: false }} />)
    expect(screen.getByText('×2')).toHaveClass('doubleMarkEnter')
  })
})

it('permite confirmar o placar após substituição só antes da trava', () => {
  const onSave = vi.fn()
  const prediction = makePrediction({ needs_review: 1 })
  const view = renderCard(makeMatch(), prediction, { onSave })
  fireEvent.click(screen.getByRole('button', { name: 'Confirmar palpite' }))
  expect(onSave).toHaveBeenCalledWith('match-1', 1, 2, null)
  view.rerender(
    <MatchCard match={makeMatch({ status: 'live' })} prediction={prediction} onSave={onSave} />,
  )
  expect(screen.queryByText(/Um time mudou/)).toBeNull()
})
