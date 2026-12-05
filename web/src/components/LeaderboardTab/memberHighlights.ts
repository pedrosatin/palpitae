import {
  achievedExactMilestones,
  exactMilestoneBadgeLabel,
  exactMilestonesTitle,
  highestExactMilestoneFromHits,
} from '../../lib/exactMilestones'
import { STREAK_BADGE_MIN, streakLabel } from '../../lib/roundSummary'
import { UNLIKELY_EXACT_BADGE_LABEL, unlikelyExactBadgeTitle } from '../../lib/unlikelyExact'

export interface MemberHighlight {
  label: string
  title: string
}

interface MemberHighlightInput {
  isOwner: boolean
  isKing: boolean
  streak: number
  exactHits: number
  unlikelyExact: boolean
}

/**
 * Selos de um membro em ordem de prioridade: rei da rodada, improvável, sequência,
 * marco de exatos e admin. A linha sob o nome mostra só o primeiro; o modal de
 * palpites do membro mostra todos.
 */
export function memberHighlights(input: MemberHighlightInput): MemberHighlight[] {
  const highlights: MemberHighlight[] = []
  if (input.isKing) {
    highlights.push({ label: 'rei da rodada', title: 'Mais pontos na rodada' })
  }
  if (input.unlikelyExact) {
    highlights.push({ label: UNLIKELY_EXACT_BADGE_LABEL, title: unlikelyExactBadgeTitle() })
  }
  if (input.streak >= STREAK_BADGE_MIN) {
    highlights.push({ label: `${input.streak} rodadas seguidas`, title: streakLabel(input.streak) })
  }
  const milestone = highestExactMilestoneFromHits(input.exactHits)
  if (milestone) {
    highlights.push({
      label: exactMilestoneBadgeLabel(milestone),
      title: exactMilestonesTitle(achievedExactMilestones(input.exactHits)),
    })
  }
  if (input.isOwner) {
    highlights.push({ label: 'admin', title: 'Administrador do grupo' })
  }
  return highlights
}
