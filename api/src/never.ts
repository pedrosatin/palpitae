/** Fail at compile time when a switch over a closed union misses a variant. */
export function assertNever(value: never): never {
  throw new Error(`unreachable: ${JSON.stringify(value)}`)
}
