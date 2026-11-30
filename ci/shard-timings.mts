import type { FileSeconds } from './assign-shards.mts'

// Timings older than this no longer describe the suite closely enough to balance by.
export const SHARD_TIMINGS_MAX_AGE_DAYS = 14

export type ShardTimings = { generatedAt: string; seconds: FileSeconds }

/**
 * The recorded timings, or undefined when the text is absent, unparseable, of the wrong shape, or
 * older than the maximum age. Callers fall back to count-based sharding on undefined.
 */
export function parseFreshTimings(text: string | undefined, now: Date): FileSeconds | undefined {
  if (text === undefined) return undefined
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return undefined
  }
  if (typeof parsed !== 'object' || parsed === null) return undefined
  const { generatedAt, seconds } = parsed as Partial<ShardTimings>
  if (typeof generatedAt !== 'string' || typeof seconds !== 'object' || seconds === null) {
    return undefined
  }
  const ageMilliseconds = now.getTime() - Date.parse(generatedAt)
  if (!(ageMilliseconds <= SHARD_TIMINGS_MAX_AGE_DAYS * 86_400_000)) return undefined
  const entries = Object.entries(seconds)
  const valid = entries.every(
    ([, value]) => typeof value === 'number' && Number.isFinite(value) && value >= 0,
  )
  return valid && entries.length > 0 ? seconds : undefined
}
