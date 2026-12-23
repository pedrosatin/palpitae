import { clearStoredDrafts } from './predictionDraftStorage'

const KEY_PREFIX = 'palpitae:forma-da-visita:'
const MAX_COUNT = 999

export type VisitShape = Record<string, number | boolean>

function isShapeValue(value: unknown): value is number | boolean {
  if (typeof value === 'boolean') return true
  return Number.isInteger(value) && (value as number) >= 0 && (value as number) <= MAX_COUNT
}

function shapeFrom(value: unknown): VisitShape {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return {}
  return Object.fromEntries(
    Object.entries(value).filter((entry): entry is [string, number | boolean] =>
      isShapeValue(entry[1]),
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
