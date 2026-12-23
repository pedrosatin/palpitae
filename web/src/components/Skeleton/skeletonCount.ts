export function skeletonCount(known: unknown, fallback: number, max: number): number {
  return Math.min(typeof known === 'number' && known > 0 ? known : fallback, max)
}
