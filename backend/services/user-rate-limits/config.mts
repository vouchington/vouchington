import { DynamicConfig } from '@data-stores/valkey'
import { AsyncLocalStorage } from 'node:async_hooks'
import type { RateLimitCategory } from './types.mts'

export const RATE_LIMIT_CONFIG_KEY = 'rate-limit-thresholds'
export const MAX_POST_TYPE_GAP_SECONDS = 31_536_000

const postTypeGapDefaults = {
  experience: [604_800, 604_800, 604_800, 604_800, 604_800, 604_800],
  experience_follow_up: [86_400, 86_400, 86_400, 86_400, 86_400, 86_400],
  review: [2_592_000, 2_592_000, 2_592_000, 2_592_000, 2_592_000, 2_592_000],
  discussion: [604_800, 604_800, 259_200, 259_200, 86_400, 86_400],
  comment: [1_800, 1_800, 900, 900, 300, 300],
  own_post_comment: [300, 300, 60, 60, 30, 30],
} as const

type PostTypeGapKind = keyof typeof postTypeGapDefaults

const postTypeGapFields = Object.fromEntries(
  Object.entries(postTypeGapDefaults).flatMap(([kind, gaps]) =>
    gaps.map((gap, tier) => [`${kind}_tier${tier}_gap_seconds`, gap]),
  ),
)

export const rateLimitConfig = new DynamicConfig({
  key: RATE_LIMIT_CONFIG_KEY,
  fieldTypes: {
    ...Object.fromEntries(Object.keys(postTypeGapFields).map(field => [field, 'number' as const])),
    post_type_cooldowns_enabled: 'boolean',
    // Read operations (per window)
    read_tier0: 'number',
    read_tier1: 'number',
    read_tier2: 'number',
    read_tier3: 'number',
    read_tier4: 'number',
    read_tier5: 'number',
    // Write operations (per window)
    write_tier0: 'number',
    write_tier1: 'number',
    write_tier2: 'number',
    write_tier3: 'number',
    write_tier4: 'number',
    write_tier5: 'number',
    // Sensitive operations (per window)
    sensitive_tier0: 'number',
    sensitive_tier1: 'number',
    sensitive_tier2: 'number',
    sensitive_tier3: 'number',
    sensitive_tier4: 'number',
    sensitive_tier5: 'number',
    // TTL seconds per category
    read_ttl: 'number',
    write_ttl: 'number',
    sensitive_ttl: 'number',
  },
  defaultFields: {
    ...postTypeGapFields,
    post_type_cooldowns_enabled: false,
    read_tier0: 180,
    read_tier1: 180,
    read_tier2: 300,
    read_tier3: 600,
    read_tier4: 1000,
    read_tier5: 1500,
    write_tier0: 15,
    write_tier1: 15,
    write_tier2: 30,
    write_tier3: 60,
    write_tier4: 100,
    write_tier5: 150,
    sensitive_tier0: 5,
    sensitive_tier1: 5,
    sensitive_tier2: 5,
    sensitive_tier3: 10,
    sensitive_tier4: 15,
    sensitive_tier5: 20,
    read_ttl: 60,
    write_ttl: 60,
    sensitive_ttl: 60,
  },
})

export function getPostTypeGapSeconds(kind: PostTypeGapKind, tier: number): number {
  const key = `${kind}_tier${tier}_gap_seconds`
  const value = rateLimitConfig.getFields()[key]
  if (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value > 0 &&
    value <= MAX_POST_TYPE_GAP_SECONDS
  ) {
    return value
  }
  const fallback = postTypeGapFields[key]
  if (typeof fallback === 'number') return fallback
  throw new Error(`Invalid trust tier for post type gap: ${tier}`)
}

export function postTypeCooldownApplies(postType: string | null | undefined): boolean {
  return (
    rateLimitConfig.getFields().post_type_cooldowns_enabled === true && isCooldownPostType(postType)
  )
}

export function isCooldownPostType(
  postType: string | null | undefined,
): postType is 'comment' | 'review' | 'discussion' | 'experience' {
  return (
    postType === 'comment' ||
    postType === 'review' ||
    postType === 'discussion' ||
    postType === 'experience'
  )
}

// Admission captures the flag before choosing its transaction isolation level.
const admissionCooldown = new AsyncLocalStorage<boolean>()

export function withAdmissionPostTypeCooldown<T>(enabled: boolean, work: () => T): T {
  return admissionCooldown.run(enabled, work)
}

export function admissionPostTypeCooldownEnabled(): boolean {
  return admissionCooldown.getStore() === true
}

export function getRateLimitThreshold(category: RateLimitCategory, tier: number): number {
  const key = `${category}_tier${tier}`
  const value = rateLimitConfig.getFields()[key]
  return typeof value === 'number' ? value : 10
}

export function getRateLimitTtl(category: RateLimitCategory): number {
  const key = `${category}_ttl`
  const value = rateLimitConfig.getFields()[key]
  return typeof value === 'number' ? value : 60
}
