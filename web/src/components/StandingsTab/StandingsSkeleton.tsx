import { useMemo } from 'react'
import { isGeneralRanking, isLeagueTable, type TeamStanding } from '../../lib/standings'
import { readVisitShape } from '../../lib/visitShape'
import { RememberShape, SkeletonRegion, skeletonCount } from '../Skeleton'
import { SimulationToggle } from './SimulationToggle'
import StandingsSkeletonTable from './StandingsSkeletonTable'
import styles from './StandingsTab.module.css'

const SKELETON_TEAMS = 20
const MAX_SKELETON_TEAMS = 16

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
        <StandingsSkeletonTable teams={teams} group={shape.grupo === true} />
      </div>
    </SkeletonRegion>
  )
}
