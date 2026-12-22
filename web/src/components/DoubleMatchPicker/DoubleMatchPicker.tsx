import type { DoubleMatchRoundState } from '../../lib/doubleMatch'
import type { Match } from '../MatchCard/types'
import Select from '../Select'
import styles from './DoubleMatchPicker.module.css'

const teams = (match: Match) => `${match.home_team_name} × ${match.away_team_name}`

export default function DoubleMatchPicker({ state }: { state: DoubleMatchRoundState }) {
  const { match, locked, options, pending, error, choose } = state
  if (!locked && options.length === 0 && !error) return null
  return (
    <section className={styles.picker} aria-labelledby="double-match-title">
      <h3 id="double-match-title" className={styles.title}>
        <span aria-hidden="true" className={styles.mark}>
          ×2
        </span>
        Jogo em dobro
      </h3>
      {locked && match ? (
        <p className={styles.text}>
          Travado em <strong className={styles.teams}>{teams(match)}</strong>: o jogo já começou.
        </p>
      ) : (
        <>
          <p className={styles.text}>
            Um jogo da rodada vale o dobro dos pontos. Dá para trocar até ele começar.
          </p>
          <Select
            aria-label="Jogo em dobro da rodada"
            className={styles.select}
            value={match?.id ?? ''}
            disabled={pending}
            onChange={(e) => choose(e.target.value || null)}
          >
            <option value="">Nenhum</option>
            {options.map((m) => (
              <option key={m.id} value={m.id}>
                {teams(m)}
              </option>
            ))}
          </Select>
        </>
      )}
      {error && (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      )}
    </section>
  )
}
