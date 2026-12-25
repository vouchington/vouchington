import { write } from '@data-stores/psql'
import { seedUuid } from './common.mts'

/**
 * An administrator-bypassed post with a community review: recovery reads every eligibility and
 * armed-request predicate for it, then returns before writing or enqueueing anything.
 */
export async function seedCommunityModerationRecovery(): Promise<void> {
  await write(
    `/* seedExplainData */ UPDATE posts
     SET has_creation_moderation_bypass = TRUE
     WHERE id = $1 AND has_creation_moderation_bypass = FALSE`,
    [seedUuid(0, '05')],
  )
}
