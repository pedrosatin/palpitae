export type CompetitionTestingMarker = {
  testing_notice: boolean
}

export type PromoteBodyResult =
  | { ok: true; earlyTesting: boolean }
  | { ok: false; error: string }

export function toTestingNoticeFlag(value: unknown): boolean {
  return value === true || value === 1 || value === '1'
}

export function parsePromoteBody(
  rawBody: string,
  contentType: string | undefined,
): PromoteBodyResult {
  if (rawBody.trim() === '') {
    return { ok: true, earlyTesting: false }
  }

  const mime = (contentType ?? '').split(';', 1)[0].trim().toLowerCase()
  if (mime !== 'application/json') {
    return { ok: false, error: 'Content-Type deve ser application/json quando houver corpo' }
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(rawBody)
  } catch {
    return { ok: false, error: 'Corpo JSON inválido' }
  }

  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, error: 'Corpo deve ser um objeto JSON' }
  }

  const record = parsed as Record<string, unknown>
  if ('early_testing' in record && typeof record.early_testing !== 'boolean') {
    return { ok: false, error: 'early_testing deve ser booleano' }
  }

  return { ok: true, earlyTesting: record.early_testing === true }
}
