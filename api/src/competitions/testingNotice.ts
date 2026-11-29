export type CompetitionTestingMarker = {
  testing_notice: boolean
}

export function toTestingNoticeFlag(value: unknown): boolean {
  return value === true || value === 1 || value === '1'
}

export function earlyTestingFromBody(body: unknown): boolean {
  if (body === null || typeof body !== 'object') return false
  return (body as { early_testing?: unknown }).early_testing === true
}
