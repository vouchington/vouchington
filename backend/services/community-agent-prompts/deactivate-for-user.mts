import { beginTransaction, createAsyncGeneratorFromCursor } from '@data-stores/psql'
import sql from 'sql-template-strings'
import {
  recordCommunityAgentPromptChanges,
  snapshotCommunityAgentPrompt,
} from '@services/community-agent-prompt-audit'
import { getCommunityAgentPromptLimit } from './config.mts'
import type { CommunityAgentPrompt } from './types.mts'

/**
 * Deactivates and frees all allocated prompt slots for a user in a community.
 * Called when a moderator is removed or demoted, and after a ban whenever cleanup is owed, even if
 * that reconciliation run removed nobody.
 * @param actorUserId - Attributed in the audit log: whoever removed or demoted the user. After a
 *   ban's cleanup, the active ban's issuer, or the user themself when there is no active ban with a
 *   known issuer.
 * @param userId - The user whose prompts are deactivated. Need not be a current or just-removed
 *   moderator.
 */
export async function deactivateCommunityPromptsForUser(
  actorUserId: string,
  userId: string,
  communityId: string,
): Promise<void> {
  // Use a transaction so both the snapshot read and the update run on the write pool,
  // preventing replica-lag from causing a missed deactivation.
  await using query = await beginTransaction()

  // Concurrent admissions can exceed the limit. Use it only as a page size.
  const rows: CommunityAgentPrompt[] = []
  for await (const prompt of createAsyncGeneratorFromCursor<CommunityAgentPrompt>(
    sql`/* deactivateCommunityPromptsForUser */
      SELECT
        cap.id,
        cap.community_id,
        cap.created_by_id,
        cap.automod_action, cap.is_slot_allocated,
        cap.activated_at,
        cap.deactivated_at,
        cap.deleted_at,
        cap.deleted_by_id,
        ap.agent_id,
        ap.prompt,
        ap.model_name,
        ap.model_provider,
        ap.created_at,
        ap.updated_at
      FROM community_agent_prompts cap
      JOIN agent_prompts ap ON ap.id = cap.id
      WHERE cap.created_by_id = ${userId}
        AND cap.community_id = ${communityId}
        AND cap.is_slot_allocated = true
        AND cap.deleted_at IS NULL
        AND ap.deleted_at IS NULL
      ORDER BY cap.id
      `,
    { client: query.client, batchSize: getCommunityAgentPromptLimit() },
  )) {
    rows.push(prompt)
  }

  if (rows.length === 0) {
    await query.commit()
    return
  }
  await query(
    sql`/* deactivateCommunityPromptsForUser */
      -- no-mistakes-disable-next-line postgres-bounded-statements -- complete-set write scoped by idx_community_agent_prompts__community_creator_id; a LIMIT would leave stale rows. Concurrent admissions can exceed the creator’s slot limit, so release every allocated slot in this community atomically.
      UPDATE community_agent_prompts
      SET is_slot_allocated = false,
          activated_at = NULL,
          deactivated_at = CURRENT_TIMESTAMP
      WHERE created_by_id = ${userId}
        AND community_id = ${communityId}
        AND is_slot_allocated = true
        AND deleted_at IS NULL
      `,
  )

  const deactivatedAt = new Date().toISOString()
  await query.commit()
  await recordCommunityAgentPromptChanges(
    actorUserId,
    communityId,
    rows.map(prompt => ({
      agentPromptId: prompt.id,
      action: 'deactivated' as const,
      previousFields: snapshotCommunityAgentPrompt(prompt),
      nextFields: {
        ...snapshotCommunityAgentPrompt(prompt),
        is_slot_allocated: false,
        activated_at: null,
        deactivated_at: deactivatedAt,
      },
    })),
  )
}
