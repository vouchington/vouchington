import { assertCommunityAgentPromptCapacity } from './limits.mts'
import { beginTransaction } from '@data-stores/psql'
import sql from 'sql-template-strings'
import assert from 'http-assert'
import { v7 as uuidv7 } from 'uuid'
import type { CommunityAgentPrompt } from './types.mts'
import { createAgentSystemUser } from '@services/users/create-system-user'
import { createSystemAgent } from '@services/agents/create'
import { getCommunity } from '@services/communities'
import {
  recordCommunityAgentPromptChange,
  snapshotCommunityAgentPrompt,
} from '@services/community-agent-prompt-audit'

const VALID_MODEL_NAMES = new Set(['gpt-5.4-nano'])
const VALID_MODEL_PROVIDERS = new Set(['openai'])

export async function createCommunityAgentPrompt(
  currentUserId: string,
  communityId: string,
  options: {
    automod_action?: CommunityAgentPrompt['automod_action']
    prompt: string
    modelName?: string
    modelProvider?: string
  },
): Promise<CommunityAgentPrompt> {
  const { modelName = 'gpt-5.4-nano', modelProvider = 'openai' } = options
  assert(VALID_MODEL_NAMES.has(modelName), 422, `Invalid model_name: ${modelName}`)
  assert(VALID_MODEL_PROVIDERS.has(modelProvider), 422, `Invalid model_provider: ${modelProvider}`)
  const prompt = options.prompt.trim()
  assert(
    prompt.length >= 1 && prompt.length <= 10000,
    422,
    'prompt must be between 1 and 10000 characters',
  )

  const community = await getCommunity(communityId)
  assert(community, 404, 'Community not found')
  assert(!community.archived_at, 403, 'Community is archived')

  const promptId = uuidv7()
  const username = `${community.slug}-agent-${promptId.replace(/-/g, '').slice(-12)}`

  await using query = await beginTransaction()
  await assertCommunityAgentPromptCapacity(currentUserId, communityId, query)
  // ast-grep-ignore: no-three-sequential-awaits -- createAgentSystemUser returns userId for createSystemAgent, whose agentId is the FK parent consumed by the agent prompt INSERT.
  const { id: userId } = await createAgentSystemUser(username, { query })
  const { id: agentId } = await createSystemAgent(userId, 'moderator', currentUserId, { query })

  const { rows } = await query<CommunityAgentPrompt>(sql`/* createCommunityAgentPrompt */
    WITH inserted_agent_prompt AS (
      INSERT INTO agent_prompts (id, agent_id, prompt, model_name, model_provider, created_by_id)
      VALUES (
        ${promptId},
        ${agentId},
        ${prompt},
        ${modelName}::agent_models,
        ${modelProvider}::agent_model_providers,
        ${currentUserId}
      )
      RETURNING id, agent_id, prompt, model_name, model_provider, created_at, updated_at
    ), inserted_community_agent_prompt AS (
      INSERT INTO community_agent_prompts (id, community_id, created_by_id, automod_action)
      SELECT id, ${communityId}, ${currentUserId}, ${options.automod_action ?? 'record_only'}::community_automod_actions
      FROM inserted_agent_prompt
      RETURNING id, automod_action, community_id, created_by_id, is_slot_allocated, activated_at, deactivated_at,
        deleted_at, deleted_by_id
    )
    SELECT cap.id, cap.automod_action, cap.community_id, cap.created_by_id, cap.is_slot_allocated, cap.activated_at,
      cap.deactivated_at, cap.deleted_at, cap.deleted_by_id, ap.agent_id, ap.prompt,
      ap.model_name, ap.model_provider, ap.created_at, ap.updated_at
    FROM inserted_community_agent_prompt cap
    JOIN inserted_agent_prompt ap USING (id)
  `)

  const result = rows[0]
  assert(result, 500, 'Failed to create agent prompt')

  // Use the transaction result directly — avoids a read-replica read that could race with the write.
  await recordCommunityAgentPromptChange(
    currentUserId,
    communityId,
    result.id,
    'created',
    {},
    snapshotCommunityAgentPrompt(result),
    { query },
  )
  await query.commit()

  return result
}
