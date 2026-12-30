import Button from '../Button'
import { SkeletonBlock, SkeletonRegion, SkeletonText } from '../Skeleton'
import crest from '../TeamCrest/TeamCrest.module.css'
import draft from './StandingsDraft.module.css'
import StandingsSkeletonTable from './StandingsSkeletonTable'
import styles from './StandingsTab.module.css'

const TEAMS = 20
const GAMES = 6

function RoundActionSkeleton({ text }: { text: string }) {
  return (
    <button type="button" disabled tabIndex={-1}>
      <SkeletonText text={text} />
    </button>
  )
}

function GameSkeleton() {
  return (
    <li className={draft.game}>
      <div className={draft.teams}>
        {['home', 'away'].map((side) => (
          <div key={side} className={draft.team}>
            <div className={draft.teamLabel}>
              <SkeletonBlock className={`${crest.fallback} ${crest.sm}`} />
              <SkeletonText width="9ch" />
            </div>
            <div className={draft.stepper}>
              <button type="button" className={draft.step} disabled tabIndex={-1}>
                <SkeletonText width="2ch" />
              </button>
            </div>
          </div>
        ))}
      </div>
      <div className={draft.gameInfo}>
        <SkeletonText width="10ch" />
      </div>
    </li>
  )
}

export default function SharedDraftSkeleton({ own = false }: { own?: boolean }) {
  return (
    <div className={styles.root}>
      <div className={`${draft.share} ${styles.sharePending}`} aria-hidden="true">
        <Button variant="secondary" size="sm" disabled tabIndex={-1}>
          Compartilhar
        </Button>
      </div>
      <div>
        <p className="sr-only" role="status">
          {own ? 'Carregando seus palpites...' : 'Carregando classificação...'}
        </p>
        <SkeletonRegion
          scope={own ? 'simulacao-propria' : 'simulacao-compartilhada'}
          className={draft.shell}
        >
          <p className={draft.summary}>
            <SkeletonText text="Rascunho não altera seus palpites 0 de 10 jogos com placar 0 ajustados" />
          </p>
          <div className={draft.tablePane}>
            <StandingsSkeletonTable teams={TEAMS} group={false} />
          </div>
          <div className={draft.panel}>
            <div className={draft.panelHeader}>
              <button type="button" disabled tabIndex={-1}>
                <SkeletonText width="1ch" />
              </button>
              <div className={draft.round}>
                <strong>
                  <SkeletonText width="9ch" />
                </strong>
              </div>
              <button type="button" disabled tabIndex={-1}>
                <SkeletonText width="1ch" />
              </button>
              <span className={draft.toggle} />
            </div>
            <div className={draft.moveSummary} />
            <div className={draft.panelBody}>
              <div className={draft.roundActions}>
                {own && (
                  <>
                    <RoundActionSkeleton text="Meus palpites" />
                    <RoundActionSkeleton text="Galera" />
                  </>
                )}
                <RoundActionSkeleton text="Sortear" />
                <RoundActionSkeleton text="Limpar" />
              </div>
              <p className={draft.actionMessage} />
              <ul className={draft.games}>
                {Array.from({ length: GAMES }, (_, index) => (
                  <GameSkeleton key={index} />
                ))}
              </ul>
            </div>
          </div>
        </SkeletonRegion>
      </div>
    </div>
  )
}
