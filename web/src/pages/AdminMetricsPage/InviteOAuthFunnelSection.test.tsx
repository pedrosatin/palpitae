import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import InviteOAuthFunnelSection, {
  type InviteOAuthFunnelResponse,
} from './InviteOAuthFunnelSection'

const OLD = '2026-01-01 10:00:00'

function funnel(overrides: Partial<InviteOAuthFunnelResponse> = {}): InviteOAuthFunnelResponse {
  return {
    days: 30,
    opens: 20,
    opensWithCorrelation: 12,
    alreadyAuthedOpens: 3,
    alreadyAuthedCorrelations: 2,
    correlatedLogins: 4,
    technicalFailures: 2,
    unknownExits: 3,
    uniqueCorrelations: 11,
    attributionWindowHours: 24,
    correlationSince: OLD,
    avgSampleInterval: 1,
    ...overrides,
  }
}

function row(label: string): HTMLElement[] {
  return within(screen.getByText(label).closest('tr') as HTMLElement).getAllByRole('cell')
}

describe('InviteOAuthFunnelSection', () => {
  it('mostra denominadores, falha técnica e unknown sem afirmar abandono Google', () => {
    render(<InviteOAuthFunnelSection data={funnel()} />)

    expect(screen.getByText('Funil convite → OAuth · últimos 30 dias')).toBeInTheDocument()
    expect(row('aberturas no período')[1]).toHaveTextContent('20')
    expect(row('login com correlação (≤ 24 h)')[1]).toHaveTextContent('4')
    expect(row('falha técnica OAuth observada')[1]).toHaveTextContent('2')
    expect(row('saída sem conclusão (motivo desconhecido)')[1]).toHaveTextContent('3')
    expect(screen.getByText(/não afirma abandono por falta de conta Google/)).toBeInTheDocument()
    expect(screen.getByText(/Logins sem o hash do funil não entram/)).toBeInTheDocument()
  })

  it('calcula a taxa sobre correlações sem sessão, excluindo já autenticados', () => {
    render(
      <InviteOAuthFunnelSection
        data={funnel({ uniqueCorrelations: 10, alreadyAuthedCorrelations: 2, correlatedLogins: 2 })}
      />,
    )
    expect(row('correlações já autenticadas na abertura')[1]).toHaveTextContent('2')
    expect(row('correlações sem sessão (denominador OAuth)')[1]).toHaveTextContent('8')
    expect(screen.getByText('25%')).toBeInTheDocument()
  })

  it('avisa quando a API ainda não envia o funil', () => {
    render(<InviteOAuthFunnelSection data={null} />)
    expect(
      screen.getByText('Indisponível: a API ainda não envia o funil convite → OAuth.'),
    ).toBeInTheDocument()
  })
})
