import { isRecord } from './responseShape'
import type { DraftScores } from './standingsDraft'
import type { PickScore } from './standingsSimulation'

export function standingsDraftKey(userId: string, groupId: string, competitionId: string): string {
  return `palpitae:rascunho-simulacao:v1:${JSON.stringify([userId, groupId, competitionId])}`
}

function isGoalCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

function isDraftScore(value: unknown): value is PickScore | null {
  return value === null || (isRecord(value) && isGoalCount(value.home) && isGoalCount(value.away))
}

export function readStandingsDraft(key: string): DraftScores {
  const scores = new Map<string, PickScore | null>()
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(key) ?? '{}')
    if (!isRecord(stored)) return scores
    for (const [id, value] of Object.entries(stored)) {
      if (isDraftScore(value)) scores.set(id, value)
    }
  } catch {
    return scores
  }
  return scores
}

export function writeStandingsDraft(key: string, scores: DraftScores): void {
  try {
    if (scores.size === 0) localStorage.removeItem(key)
    else localStorage.setItem(key, JSON.stringify(Object.fromEntries(scores)))
  } catch {
    return
  }
}
