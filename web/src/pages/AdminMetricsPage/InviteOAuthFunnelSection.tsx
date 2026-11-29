import { CollectionNotice } from './CollectionNotice'
import { formatCount } from './format'
import styles from './AdminMetricsPage.module.css'

/**
 * Funil convite → OAuth (24 h). Consome GET /metrics/invite-oauth-funnel:
 * aberturas correlacionadas, logins atribuídos, falhas técnicas observadas e
 * saídas sem evidência (unknown). Não interpreta unknown como abandono por
 * falta de conta Google, nem conta logins globais sem correlação.
 */

export interface InviteOAuthFunnelResponse {
  days: number
  opens: number
  opensWithCorrelation: number
  alreadyAuthedOpens: number
  alreadyAuthedCorrelations?: number
  correlatedLogins: number
  technicalFailures: number
  unknownExits: number
  uniqueCorrelations: number
  attributionWindowHours: number
  correlationSince: string | null
  avgSampleInterval: number
  limits?: {
    maxOpenGroups: number
    maxOutcomeGroups: number
    truncated?: boolean
    note: string
  }
}

function isInviteOAuthFunnel(
  data: InviteOAuthFunnelResponse | null,
): data is InviteOAuthFunnelResponse {
  return (
    !!data &&
    typeof data.opens === 'number' &&
    typeof data.correlatedLogins === 'number' &&
    typeof data.unknownExits === 'number'
  )
}

function alreadyAuthedCount(data: InviteOAuthFunnelResponse): number {
  return data.alreadyAuthedCorrelations ?? data.alreadyAuthedOpens
}

function eligibleCorrelations(data: InviteOAuthFunnelResponse): number {
  return Math.max(0, data.uniqueCorrelations - alreadyAuthedCount(data))
}

function conversion(data: InviteOAuthFunnelResponse): string {
  const denominator = eligibleCorrelations(data)
  if (denominator <= 0) return '—'
  return `${Math.round((data.correlatedLogins / denominator) * 100)}%`
}

export default function InviteOAuthFunnelSection({
  data,
}: {
  data: InviteOAuthFunnelResponse | null
}) {
  if (!isInviteOAuthFunnel(data)) {
    return (
      <section className={styles.section}>
        <h2 className={styles.sectionTitle}>Funil convite → OAuth</h2>
        <p className={styles.hint}>
          Indisponível: a API ainda não envia o funil convite → OAuth.
        </p>
      </section>
    )
  }

  const estimated = data.avgSampleInterval > 1.01
  const events = (n: number) => `${estimated ? '≈ ' : ''}${formatCount(n)}`
  const distinct = (n: number) => formatCount(n)
  const authedCorrelations = alreadyAuthedCount(data)
  const eligible = eligibleCorrelations(data)

  return (
    <section className={styles.section}>
      <h2 className={styles.sectionTitle}>
        Funil convite → OAuth · últimos {data.days} dias
      </h2>
      <CollectionNotice
        subject="Correlação anônima das aberturas"
        since={data.correlationSince}
        days={data.days}
      />
      {estimated && (
        <p className={styles.samplingWarning}>
          Analytics Engine amostrando: as contagens de aberturas são estimativas e as correlações
          distintas representam piso mínimo.
        </p>
      )}
      {data.limits?.truncated && (
        <p className={styles.samplingWarning}>
          Consulta atingiu o teto de {data.limits.maxOpenGroups} grupos: o funil do período está
          parcial.
        </p>
      )}
      <div className={styles.tableScroll}>
        <table className={styles.table} aria-label="Funil convite para OAuth">
          <thead>
            <tr>
              <th>etapa</th>
              <th className={styles.num}>contagem</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>aberturas no período</td>
              <td className={styles.num}>{events(data.opens)}</td>
            </tr>
            <tr>
              <td>aberturas com correlação</td>
              <td className={styles.num}>{events(data.opensWithCorrelation)}</td>
            </tr>
            <tr>
              <td>correlações distintas</td>
              <td className={styles.num}>{distinct(data.uniqueCorrelations)}</td>
            </tr>
            <tr>
              <td>correlações já autenticadas na abertura</td>
              <td className={styles.num}>{distinct(authedCorrelations)}</td>
            </tr>
            <tr>
              <td>correlações sem sessão (denominador OAuth)</td>
              <td className={styles.num}>{distinct(eligible)}</td>
            </tr>
            <tr>
              <td>login com correlação (≤ {data.attributionWindowHours} h)</td>
              <td className={styles.num}>{distinct(data.correlatedLogins)}</td>
            </tr>
            <tr>
              <td>falha técnica OAuth observada</td>
              <td className={styles.num}>{distinct(data.technicalFailures)}</td>
            </tr>
            <tr>
              <td>saída sem conclusão (motivo desconhecido)</td>
              <td className={styles.num}>{distinct(data.unknownExits)}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p className={styles.hint}>
        Taxa correlações sem sessão → login atribuído: <strong>{conversion(data)}</strong>. Janela
        de atribuição: {data.attributionWindowHours} h após a abertura (cookie anônimo; aberturas
        nas últimas {data.attributionWindowHours} h ainda podem converter). Logins sem o hash do
        funil não entram nesta conta.
      </p>
      <p className={styles.hint}>
        “Motivo desconhecido” é falta de evidência de sucesso ou de falha técnica — não afirma
        abandono por falta de conta Google. Falha técnica cobre `oauth_error` e `login_failure`
        com a mesma correlação.
      </p>
    </section>
  )
}
