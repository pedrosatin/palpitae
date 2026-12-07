import { type CompetitionType, isLeagueTable } from './standings'

export type StandingsZone = {
  kind: 'title' | 'continental' | 'relegation'
  label: string
  first: number
  last: number
}

const brasileirao = {
  teams: 20,
  titlePlaces: 1,
  continentalPlaces: 6,
  continentalLabel: 'G6',
  relegationPlaces: 4,
  relegationLabel: 'Z4',
}

const competitionRules = new Map([
  ['BSA', brasileirao],
  ['2013', brasileirao],
])

export function standingsZones(
  competitionType: CompetitionType | null | undefined,
  competitionCode: string | null | undefined,
  group: string,
): StandingsZone[] {
  if (competitionType !== 'league' || !competitionCode || !isLeagueTable(group)) return []

  const rule = competitionRules.get(competitionCode)
  if (!rule) return []

  return [
    { kind: 'title', label: 'Título', first: 1, last: rule.titlePlaces },
    {
      kind: 'continental',
      label: rule.continentalLabel,
      first: rule.titlePlaces + 1,
      last: rule.continentalPlaces,
    },
    {
      kind: 'relegation',
      label: rule.relegationLabel,
      first: rule.teams - rule.relegationPlaces + 1,
      last: rule.teams,
    },
  ]
}

export function standingsZoneAt(
  zones: StandingsZone[],
  position: number,
): StandingsZone | undefined {
  return zones.find(({ first, last }) => position >= first && position <= last)
}
