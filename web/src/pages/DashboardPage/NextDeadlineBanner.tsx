import { Link } from 'react-router-dom'
import { trackEvent } from '../../analytics/ga'
import { allPredictedWord, formatLongWhen, type DeadlineBanner } from '../../lib/dashboardStatus'
import { predictionsPath } from '../../lib/rounds'
import styles from './NextDeadlineBanner.module.css'

export default function NextDeadlineBanner({
  banner,
  nowMs,
}: {
  banner: DeadlineBanner
  nowMs: number
}) {
  if (banner.kind !== 'pending') {
    return (
      <section className={styles.banner} data-kind="clear" aria-label="Próximo prazo">
        <div className={styles.text}>
          <h1>Tudo palpitado</h1>
          <p>
            {banner.round.label} {allPredictedWord(banner.round.agreement)}
          </p>
        </div>
      </section>
    )
  }

  const { match, totalPending, groupsWithPending } = banner

  return (
    <section className={styles.banner} data-kind="pending" aria-label="Próximo prazo">
      <div className={styles.text}>
        <h1>{totalPending === 1 ? 'Falta 1 palpite' : `Faltam ${totalPending} palpites`}</h1>
        {(match || groupsWithPending > 1) && (
          <p>
            {match && (
              <>
                <span className={styles.teams} title={`${match.home_team} × ${match.away_team}`}>
                  {match.home_team} × {match.away_team}
                </span>
                {' fecha '}
                <strong>{formatLongWhen(match.start_time, nowMs)}</strong>
              </>
            )}
            {groupsWithPending > 1 && `${match ? ' · ' : ''}em ${groupsWithPending} grupos`}
          </p>
        )}
      </div>
      <Link
        className={styles.action}
        to={predictionsPath(banner.groupId, match?.round ?? null)}
        title={`Palpitar em ${banner.groupName}`}
        aria-label={`Palpitar agora em ${banner.groupName}`}
        onClick={() => trackEvent('click_dashboard_proximo_prazo')}
      >
        Palpitar agora
      </Link>
    </section>
  )
}
