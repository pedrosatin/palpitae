import { clearStoredDrafts } from './predictionDraftStorage'

const KEY_PREFIX = 'palpitae:forma-da-visita:'

export type VisitShape = Record<string, number | boolean>

function shapeFrom(value: unknown): VisitShape {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return {}
  return Object.fromEntries(
    Object.entries(value).filter(
      (entry): entry is [string, number | boolean] =>
        typeof entry[1] === 'boolean' || (Number.isInteger(entry[1]) && (entry[1] as number) >= 0),
    ),
  )
}

export function readVisitShape(scope: string): VisitShape {
  try {
    return shapeFrom(JSON.parse(localStorage.getItem(KEY_PREFIX + scope) ?? 'null'))
  } catch {
    return {}
  }
}

export function writeVisitShape(scope: string, shape: VisitShape): void {
  try {
    localStorage.setItem(KEY_PREFIX + scope, JSON.stringify(shapeFrom(shape)))
  } catch {
    return
  }
}

export function clearVisitShapes(): void {
  clearStoredDrafts(KEY_PREFIX)
}
