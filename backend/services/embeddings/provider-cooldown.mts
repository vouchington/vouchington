import { rateLimiterValkeyClient } from '@data-stores/valkey-rate-limiter'
import { extendCooldown } from 'valkyries/conditional'

const KEY_PREFIX = 'background-cpu:provider-cooldown'

function cooldownKey(groupKey: string): string {
  return `${KEY_PREFIX}:{${groupKey}}`
}

/** A provider cooldown is shared by every worker serving this ordering lane. */
export async function getCpuProviderCooldownRemainingMs(groupKey: string): Promise<number | null> {
  const remainingMs = await rateLimiterValkeyClient.pttl(cooldownKey(groupKey))
  return remainingMs > 0 ? remainingMs : null
}

/** A concurrent shorter Retry-After cannot shorten an existing provider cooldown. */
export function extendCpuProviderCooldownMs(groupKey: string, durationMs: number): Promise<number> {
  return extendCooldown(cooldownKey(groupKey), durationMs, { client: rateLimiterValkeyClient })
}
