import { Link } from 'react-router-dom'
import { trackEvent } from '../../analytics/ga'
import { allPredictedWord, formatLongWhen, type DeadlineBanner } from '../../lib/dashboardStatus'
import { predictionsPath } from '../../lib/rounds'
import NextDeadlineBannerShell from './NextDeadlineBannerShell'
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
      <NextDeadlineBannerShell kind="clear">
        <h1>Tudo palpitado</h1>
        <p>
          {banner.round.label} {allPredictedWord(banner.round.agreement)}
        </p>
      </NextDeadlineBannerShell>
    )
  }

  const { match, totalPending, groupsWithPending } = banner

  return (
    <NextDeadlineBannerShell
      kind="pending"
      action={
        <Link
          className={styles.action}
          to={predictionsPath(banner.groupId, match?.round ?? null)}
          title={`Palpitar em ${banner.groupName}`}
          aria-label={`Palpitar agora em ${banner.groupName}`}
          onClick={() => trackEvent('click_dashboard_proximo_prazo')}
        >
          Palpitar agora
        </Link>
      }
    >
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
    </NextDeadlineBannerShell>
  )
}
