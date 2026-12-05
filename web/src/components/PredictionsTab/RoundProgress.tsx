import { closingText } from '../../lib/matchTime'
import { progressLabel, roundProgress } from '../../lib/roundProgress'
import CheckIcon from '../CheckIcon'
import type { Match, Prediction } from '../MatchCard/types'
import styles from './PredictionsTab.module.css'

interface RoundProgressProps {
  roundMatches: Match[]
  predictions: Map<string, Prediction>
  now: number
}

/**
 * Linha abaixo do seletor de rodada com quantos jogos abertos faltam e quando fecha
 * o próximo. O contador é região `status`: a confirmação de um palpite muda o texto,
 * e o leitor de tela anuncia o novo total. A linha some quando a rodada não tem jogo
 * aberto.
 */
export default function RoundProgress({ roundMatches, predictions, now }: RoundProgressProps) {
  const progress = roundProgress(roundMatches, predictions, now)
  if (!progress) return null
  const complete = progress.predicted === progress.total

  return (
    <p className={styles.roundProgress}>
      <span role="status" className={complete ? styles.progressDone : styles.progressPending}>
        {complete && <CheckIcon />}
        {progressLabel(progress)}
      </span>
      {progress.nextClosing && (
        <>
          <span aria-hidden="true">·</span>
          <span>
            o próximo fecha{' '}
            <strong className={styles.progressClosing}>
              {closingText(progress.nextClosing, now)}
            </strong>
          </span>
        </>
      )}
    </p>
  )
}
