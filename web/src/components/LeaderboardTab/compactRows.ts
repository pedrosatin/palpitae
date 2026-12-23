export const COMPACT_ROWS = 8

export function compactShape(members: number, expanded: boolean) {
  const hasMore = members > COMPACT_ROWS
  return { rows: hasMore && !expanded ? COMPACT_ROWS : members, hasMore }
}
