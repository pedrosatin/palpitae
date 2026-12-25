import { readVisitShape, type VisitShape } from '../../lib/visitShape'

export const HEADER_SCOPE = 'barra'

export function headerMemory(canCreateGroup: boolean): VisitShape {
  return { criarGrupo: canCreateGroup }
}

export function remembersCreateGroup() {
  return readVisitShape(HEADER_SCOPE).criarGrupo !== false
}
