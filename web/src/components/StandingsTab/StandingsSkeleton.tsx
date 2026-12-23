import { useMemo } from 'react'
import { isGeneralRanking, isLeagueTable, type TeamStanding } from '../../lib/standings'
import { readVisitShape } from '../../lib/visitShape'
import {
  RememberShape,
  SkeletonBlock,
  SkeletonRegion,
  SkeletonText,
  skeletonCount,
} from '../Skeleton'
import crest from '../TeamCrest/TeamCrest.module.css'
import { SimulationToggle } from './SimulationToggle'
import { StandingsShell } from './StandingsShell'
import styles from './StandingsTab.module.css'

const SKELETON_TEAMS = 20
const MAX_SKELETON_TEAMS = 16
const TEAM_WIDTHS = ['9ch', '7ch', '11ch', '8ch', '10ch']
const STATS = ['p', 'j', 'v', 'e', 'd']
const EXTRA_STATS = ['gp', 'gc', 'sg']

function standingsScope(competitionKey: string) {
  return `tabela:${competitionKey}`
}

export function RememberStandingsShape({
  groupId,
  group,
  teams,
  canSimulate,
}: {
  groupId: string | undefined
  group: string
  teams: TeamStanding[] | undefined
  canSimulate: boolean
}) {
  if (groupId === undefined || !teams) return null
  return (
    <RememberShape
      scope={standingsScope(groupId)}
      shape={{
        teams: teams.length,
        simular: canSimulate,
        grupo: !isLeagueTable(group) && !isGeneralRanking(group),
      }}
    />
  )
}

export default function StandingsSkeleton({
  scopeKey,
  label = 'Carregando classificação...',
}: {
  scopeKey: string
  label?: string
}) {
  const shape = useMemo(() => readVisitShape(standingsScope(scopeKey)), [scopeKey])
  const teams = skeletonCount(shape.teams, SKELETON_TEAMS, MAX_SKELETON_TEAMS)
  return (
    <SkeletonRegion scope={standingsScope(scopeKey)} label={label}>
      <div className={styles.root}>
        {shape.simular !== false && (
          <div className={styles.simBar}>
            <SimulationToggle mode="atual" canEdit onChange={() => {}} />
          </div>
        )}
        <div className={styles.group}>
          {shape.grupo === true ? (
            <div className={styles.groupHeader}>
              <SkeletonText text="Grupo A" />
              <span className={styles.groupHint}>
                <SkeletonText text="ver jogos" />
              </span>
            </div>
          ) : (
            <div className={`${styles.groupHeader} ${styles.groupHeaderStatic}`}>
              <span>
                <SkeletonText text="Classificação" />
              </span>
            </div>
          )}
          <StandingsShell>
            {Array.from({ length: teams }, (_, index) => (
              <tr key={index}>
                <td className={styles.colPos}>{index + 1}</td>
                <td className={styles.colCrest}>
                  <SkeletonBlock className={`${crest.fallback} ${crest.sm}`} />
                </td>
                <td className={styles.colTeam}>
                  <SkeletonText width={TEAM_WIDTHS[index % TEAM_WIDTHS.length]} />
                </td>
                {STATS.map((stat) => (
                  <td key={stat}>
                    <SkeletonText width="1ch" />
                  </td>
                ))}
                {EXTRA_STATS.map((stat) => (
                  <td key={stat} className={styles.extra}>
                    <SkeletonText width="1ch" />
                  </td>
                ))}
                <td aria-hidden="true" className={`${styles.colForm} ${styles.extra}`} />
              </tr>
            ))}
          </StandingsShell>
        </div>
      </div>
    </SkeletonRegion>
  )
}
