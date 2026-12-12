import type { QueryOptions } from '@data-stores/psql'
import type { RaidModeSuggestion } from './types.mts'

/**
 * Vote-integrity velocity-spike flags were the only raid signal and no longer exist; the
 * response shape stays until the clients and the raid-mode panel drop the suggestion.
 */
export async function getRaidModeSuggestion(
  _communityId: string,
  _options: QueryOptions = {},
): Promise<RaidModeSuggestion> {
  return { velocity_spike: false, flag_count: 0, latest_flagged_at: null }
}
