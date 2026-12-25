import createError from 'http-errors'
import { isFeatureFlagEnabled } from '@services/feature-flags'
import { attachPostClaims, attachReportClaims } from './get.mts'
import type { ModerationQueueClaim } from './types.mts'

export async function assertModerationQueueClaimsEnabled(): Promise<void> {
  if (!(await isFeatureFlagEnabled('moderationQueueClaims'))) throw createError(404, 'Not found')
}

/** Post claims for a queue read; every entry is unclaimed while queue claims are switched off. */
export async function attachEnabledPostClaims<T extends { id: string }>(
  entries: T[],
): Promise<(T & { claim: ModerationQueueClaim | null })[]> {
  if (!(await isFeatureFlagEnabled('moderationQueueClaims'))) return unclaimed(entries)
  return attachPostClaims(entries)
}

/** Report claims for a queue read; every entry is unclaimed while queue claims are switched off. */
export async function attachEnabledReportClaims<T extends { id: string }>(
  entries: T[],
): Promise<(T & { claim: ModerationQueueClaim | null })[]> {
  if (!(await isFeatureFlagEnabled('moderationQueueClaims'))) return unclaimed(entries)
  return attachReportClaims(entries)
}

function unclaimed<T>(entries: T[]): (T & { claim: null })[] {
  return entries.map(entry => ({ ...entry, claim: null }))
}
