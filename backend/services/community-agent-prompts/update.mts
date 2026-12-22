import { beginTransaction, write } from '@data-stores/psql'
import sql from 'sql-template-strings'
import assert from 'http-assert'
import { getCommunity } from '@services/communities'
import type { CommunityAgentPrompt } from './types.mts'
import type { PrivateUser } from '@services/users/types'
import {
  recordCommunityAgentPromptChange,
  snapshotCommunityAgentPrompt,
} from '@services/community-agent-prompt-audit'
import { getLockedActiveCommunityMember } from './get-locked-community-member.mts'

/** `existing` is the row the caller already loaded and matched to the community. */
export async function updateCommunityAgentPrompt(
  currentUser: PrivateUser,
  existing: CommunityAgentPrompt,
  updates: {
    prompt?: string
    automod_action?: CommunityAgentPrompt['automod_action']
  },
): Promise<CommunityAgentPrompt> {
  const promptId = existing.id
  const community = await getCommunity(existing.community_id)
  assert(community, 404, 'Community not found')
  assert(!community.archived_at, 403, 'Community is archived')
  const trimmedPrompt = updates.prompt?.trim()
  if (trimmedPrompt !== undefined) {
    assert(
      trimmedPrompt.length >= 1 && trimmedPrompt.length <= 10000,
      422,
      'prompt must be between 1 and 10000 characters',
    )
  }

  await using query = await beginTransaction()

  const options = { query }
  const membership = await getLockedActiveCommunityMember(
    existing.community_id,
    currentUser.id,
    options,
  )
  const updated = { ...existing }
  const previous = { ...existing }
  const admin = currentUser.roles.includes('administrator')
  if (trimmedPrompt !== undefined || updates.automod_action === undefined) {
    assert(
      existing.created_by_id === currentUser.id && (admin || membership !== null),
      403,
      'Forbidden',
    )
  }
  if (updates.automod_action !== undefined) {
    assert(
      admin || membership?.role === 'owner' || membership?.role === 'moderator',
      403,
      'Forbidden',
    )
    const result = await write<{ previous_action: CommunityAgentPrompt['automod_action'] }>(
      sql`/* updateCommunityAgentPromptAction */
      UPDATE community_agent_prompts cap
      SET automod_action = ${updates.automod_action}
      WHERE cap.id = ${promptId} AND cap.community_id = ${existing.community_id}
        AND cap.deleted_at IS NULL
        AND EXISTS (SELECT 1 FROM communities c WHERE c.id = cap.community_id
          AND c.archived_at IS NULL AND c.deleted_at IS NULL)
      RETURNING OLD.automod_action AS previous_action
    `,
      options,
    )
    assert(result.rows[0], 404, 'Prompt not found')
    previous.automod_action = result.rows[0].previous_action
    updated.automod_action = updates.automod_action
  }
  if (trimmedPrompt !== undefined) {
    const result = await write<{ previous_prompt: string; updated_at: Date }>(
      sql`/* updateCommunityAgentPrompt */
      UPDATE agent_prompts ap SET prompt = ${trimmedPrompt}, updated_by_id = ${currentUser.id}
      FROM community_agent_prompts cap
      WHERE ap.id = ${promptId} AND ap.deleted_at IS NULL AND cap.id = ap.id
        AND cap.created_by_id = ${currentUser.id} AND cap.deleted_at IS NULL
      RETURNING OLD.prompt AS previous_prompt, NEW.updated_at
    `,
      options,
    )
    assert(result.rows[0], 404, 'Prompt not found')
    previous.prompt = result.rows[0].previous_prompt
    updated.prompt = trimmedPrompt
    updated.updated_at = result.rows[0].updated_at
  }

  const prev = snapshotCommunityAgentPrompt(previous)
  const next = snapshotCommunityAgentPrompt(updated)
  if (JSON.stringify(prev) !== JSON.stringify(next)) {
    await recordCommunityAgentPromptChange(
      currentUser.id,
      existing.community_id,
      promptId,
      'updated',
      prev,
      next,
      options,
    )
  }

  await query.commit()
  return updated
}
