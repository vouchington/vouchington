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
import { communityRuleQuestion } from '@voucha/types/entities/community-moderation-classifier'
import { getCommunityAgentPrompt } from './get.mts'
import type { CommunityMemberRole } from '@services/communities/types'

export async function updateCommunityAgentPrompt(
  currentUser: PrivateUser,
  target: Pick<CommunityAgentPrompt, 'id' | 'community_id'>,
  updates: {
    prompt?: string
    automod_action?: CommunityAgentPrompt['automod_action']
  },
): Promise<CommunityAgentPrompt> {
  const { id: promptId, community_id: communityId } = target
  const community = await getCommunity(communityId)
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
  const { rows } = await write<{ created_by_id: string | null; role: CommunityMemberRole | null }>(
    sql`/* getCommunityAgentPromptEditAccess */
      SELECT cap.created_by_id, member.role
      FROM community_agent_prompts cap
      JOIN agent_prompts ap ON ap.id = cap.id AND ap.deleted_at IS NULL
      LEFT JOIN community_members member ON member.community_id = cap.community_id
        AND member.user_id = ${currentUser.id} AND member.removed_at IS NULL
      WHERE cap.id = ${promptId} AND cap.community_id = ${communityId}
        AND cap.deleted_at IS NULL
    `,
    options,
  )
  const access = rows[0]
  assert(access, 404, 'Prompt not found')
  const previous: Partial<CommunityAgentPrompt> = {}
  const admin = currentUser.roles.includes('administrator')
  if (trimmedPrompt !== undefined || updates.automod_action === undefined) {
    assert(
      access.created_by_id === currentUser.id && (admin || access.role !== null),
      403,
      'Forbidden',
    )
  }
  if (updates.automod_action !== undefined) {
    assert(admin || access.role === 'owner' || access.role === 'moderator', 403, 'Forbidden')
    const result = await write<{ previous_action: CommunityAgentPrompt['automod_action'] }>(
      sql`/* updateCommunityAgentPromptAction */
      UPDATE community_agent_prompts cap
      SET automod_action = ${updates.automod_action}
      WHERE cap.id = ${promptId} AND cap.community_id = ${communityId}
        AND cap.deleted_at IS NULL
        AND EXISTS (SELECT 1 FROM communities c WHERE c.id = cap.community_id
          AND c.archived_at IS NULL AND c.deleted_at IS NULL)
      RETURNING OLD.automod_action AS previous_action
    `,
      options,
    )
    assert(result.rows[0], 404, 'Prompt not found')
    previous.automod_action = result.rows[0].previous_action
    // A new question makes the rule one that stored results have not answered, as a rewording does.
    if (
      communityRuleQuestion(previous.automod_action) !==
      communityRuleQuestion(updates.automod_action)
    ) {
      await write(
        sql`/* touchCommunityAgentPromptQuestion */
        UPDATE agent_prompts SET updated_by_id = ${currentUser.id}
        WHERE id = ${promptId} AND deleted_at IS NULL
      `,
        options,
      )
    }
  }
  if (trimmedPrompt !== undefined) {
    const result = await write<{ previous_prompt: string }>(
      sql`/* updateCommunityAgentPrompt */
      UPDATE agent_prompts ap SET prompt = ${trimmedPrompt}, updated_by_id = ${currentUser.id}
      FROM community_agent_prompts cap
      WHERE ap.id = ${promptId} AND ap.deleted_at IS NULL AND cap.id = ap.id
        AND cap.created_by_id = ${currentUser.id} AND cap.deleted_at IS NULL
      RETURNING OLD.prompt AS previous_prompt
    `,
      options,
    )
    assert(result.rows[0], 404, 'Prompt not found')
    previous.prompt = result.rows[0].previous_prompt
  }

  const updated = await getCommunityAgentPrompt(promptId, options)
  assert(updated, 404, 'Prompt not found')
  const prev = snapshotCommunityAgentPrompt({ ...updated, ...previous })
  const next = snapshotCommunityAgentPrompt(updated)
  if (JSON.stringify(prev) !== JSON.stringify(next)) {
    await recordCommunityAgentPromptChange(
      currentUser.id,
      communityId,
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
