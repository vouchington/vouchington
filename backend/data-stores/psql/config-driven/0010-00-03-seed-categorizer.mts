import {
  RSS_FEED_CATEGORIZER_USERNAME,
  RSS_FEED_COLLABORATIVE_CATEGORIZER_USERNAME,
} from '@voucha/types/entities/user-constants'
import { buildSystemUserUpsertSQL } from './utils/system-user-seed.mts'

/**
 * Seeds the RSS category-source system users with a low vote weight (0.01).
 * vote_weight_override pins the weight against recalculation and the external
 * multiplier so the low signal is never overridden. The autotagger upvotes feed-mapped categories
 * it agrees with, raising their net score to 1.01+.
 *
 * Routes through buildSystemUserUpsertSQL so the reserved username is reclaimed from any
 * non-system squatter before the system row is (re)upserted; the generic helper pins an
 * override of 1, so a separate idempotent follow-up statement sets the override here.
 *
 * loaded by path by the config-driven migration runner
 */
export default function generateSeedCategorizerSQL(): string {
  return [RSS_FEED_CATEGORIZER_USERNAME, RSS_FEED_COLLABORATIVE_CATEGORIZER_USERNAME]
    .map(
      username => `${buildSystemUserUpsertSQL(username)}

UPDATE users
SET vote_weight_override = 0.01
WHERE username = '${username}' AND platform_account_kind = 'system';`,
    )
    .join('\n\n')
}
