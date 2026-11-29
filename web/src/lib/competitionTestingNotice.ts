export const COMPETITION_TESTING_NOTICE_TEXT =
  'Esta competição está em teste. O piloto e a pontuação ainda estão sendo conferidos.'

export type CompetitionTestingNoticeSource = {
  testing_notice?: boolean | null
  competition_testing_notice?: boolean | null
}

export function showsCompetitionTestingNotice(
  source: CompetitionTestingNoticeSource | null | undefined,
): boolean {
  if (!source) return false
  return source.testing_notice === true || source.competition_testing_notice === true
}
