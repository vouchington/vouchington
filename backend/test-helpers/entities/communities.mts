export { getTestCommunityInviteStorage } from './community-invite-storage.mts'
import { write, type QueryOptions } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { createRandomString } from '../data.mts'
import type { ContentProvenance } from '@voucha/types/entities/content-provenance'
import type {
  Community,
  CommunityInvite,
  CreatedCommunityInvite,
  CommunityMemberRosterVisibility,
  CommunityVisibility,
  CommunityListType,
} from '@voucha/types/entities/community'
import { hashToken } from '@modules/token-secrets'
type InsertTestCommunityOptions = QueryOptions & {
  name?: string
  markdown?: string
  slug?: string
  createdById: string
  visibility?: CommunityVisibility
  member_roster_visibility?: CommunityMemberRosterVisibility
  list_type?: CommunityListType | null
  post_approval_required_at?: Date | null
  should_allow_review_posts?: boolean
  should_allow_experience_posts?: boolean
  member_invites_allowed_at?: Date | null
  trusted_at?: Date | null
  rules_markdown?: string | null
  provenance?: ContentProvenance
}
export async function insertTestCommunity(options: InsertTestCommunityOptions): Promise<Community> {
  const random = createRandomString(8)
  const name = options.name ?? `Test Community ${random}`
  const slug = options.slug ?? `test-community-${random}`
  const { rows } = await write(
    sql`/* insertTestCommunity */
    INSERT INTO communities (
      name, markdown, slug, visibility, member_roster_visibility, list_type,
      post_approval_required_at, should_allow_review_posts, should_allow_experience_posts,
      member_invites_allowed_at, trusted_at, rules_markdown, created_by_id,
      created_via, created_via_oauth_client_id
    )
    VALUES (
      ${name}, ${options.markdown ?? null}, ${slug}, ${options.visibility ?? 'public'},
      ${options.member_roster_visibility ?? 'public'}, ${options.list_type ?? null},
      ${options.post_approval_required_at ?? null}, ${options.should_allow_review_posts ?? false},
      ${options.should_allow_experience_posts ?? false}, ${options.member_invites_allowed_at ?? null},
      ${options.trusted_at ?? null}, ${options.rules_markdown ?? null}, ${options.createdById},
      ${options.provenance?.createdVia ?? 'system'}, ${options.provenance?.oauthClientId ?? null}
    )
    RETURNING *
    `,
    options,
  )
  return rows[0] as Community
}
export async function hardDeleteTestCommunity(communityId: string): Promise<void> {
  await write(sql`/* hardDeleteTestCommunity */
    DELETE FROM communities WHERE id = ${communityId}::uuid
  `)
}
export {
  insertTestCommunityMember,
  removeTestCommunityMember,
  setTestCommunityDigestVacationSuppression,
} from './community-members.mts'
type InsertTestCommunityAgentPromptOptions = {
  communityId: string
  createdById: string
  prompt?: string
  slotAllocated?: boolean
  deletedAt?: Date | null
  deletedPromptAt?: Date | null
  deletedAgentAt?: Date | null
}
export type TestCommunityAgentPrompt = {
  id: string
  community_id: string
  created_by_id: string
  agent_id: string
  automod_action: import('@voucha/types').CommunityAutomodAction
  is_slot_allocated: boolean
  activated_at: Date | null
  deactivated_at: Date | null
  deleted_at: Date | null
  deleted_by_id: string | null
  prompt: string
  model_name: string
  model_provider: string
  created_at: Date
  updated_at: Date
}
export async function insertTestCommunityAgentPrompt(
  options: InsertTestCommunityAgentPromptOptions,
): Promise<TestCommunityAgentPrompt> {
  const { rows } = await write(
    sql`/* insertTestCommunityAgentPrompt */
    WITH prompt_id AS (
      SELECT uuidv7() AS id
    ), new_system_user AS (
      INSERT INTO users (username, platform_account_kind)
      SELECT 'test-agent-' || RIGHT(REPLACE(p.id::text, '-', ''), 12), 'system'
      FROM prompt_id p
      RETURNING id
    ), new_agent AS (
      INSERT INTO agents (system_user_id, agent_type, created_by_id, deleted_at)
      SELECT new_system_user.id, 'moderator', ${options.createdById}, ${options.deletedAgentAt ?? null}
      FROM new_system_user
      RETURNING id
    ), new_prompt AS (
      INSERT INTO agent_prompts (id, agent_id, prompt, model_name, model_provider, created_by_id, deleted_at)
      SELECT p.id, a.id, ${options.prompt ?? 'Test moderation prompt'}, 'gpt-5.4-nano', 'openai', ${options.createdById}, ${options.deletedPromptAt ?? null}
      FROM prompt_id p, new_agent a
      RETURNING *
    ), new_community_prompt AS (
      INSERT INTO community_agent_prompts (id, community_id, created_by_id, is_slot_allocated, activated_at, deleted_at)
      SELECT id, ${options.communityId}, ${options.createdById},
        ${options.slotAllocated ?? false},
        ${options.slotAllocated ? new Date() : null},
        ${options.deletedAt ?? null}
      FROM new_prompt
      RETURNING *
    )
    SELECT
      ncp.id,
      ncp.community_id,
      ncp.created_by_id,
      ncp.automod_action, ncp.is_slot_allocated,
      ncp.activated_at,
      ncp.deactivated_at,
      ncp.deleted_at,
      ncp.deleted_by_id,
      np.agent_id,
      np.prompt,
      np.model_name,
      np.model_provider,
      np.created_at,
      np.updated_at
    FROM new_community_prompt ncp
    JOIN new_prompt np ON np.id = ncp.id
    `,
  )
  return rows[0] as TestCommunityAgentPrompt
}
export async function setTestCommunityAgentPromptDeletedAt(
  promptId: string,
  deletedAt: Date | null,
): Promise<void> {
  await write(sql`/* setTestCommunityAgentPromptDeletedAt */
    UPDATE community_agent_prompts
    SET deleted_at = ${deletedAt}
    WHERE id = ${promptId}::uuid
  `)
}
/** Reassigns a community prompt to exercise source-projection reclassification. */
export async function setTestCommunityAgentPromptCommunity(
  promptId: string,
  communityId: string,
): Promise<void> {
  await write(sql`/* setTestCommunityAgentPromptCommunity */
    UPDATE community_agent_prompts
    SET community_id = ${communityId}::uuid
    WHERE id = ${promptId}::uuid
  `)
}
/** Removes only the community extension; the underlying prompt remains active. */
export async function deleteTestCommunityAgentPrompt(promptId: string): Promise<void> {
  await write(sql`/* deleteTestCommunityAgentPrompt */
    DELETE FROM community_agent_prompts
    WHERE id = ${promptId}::uuid
  `)
}
type InsertTestCommunityInviteOptions = {
  communityId: string
  invitedById: string
  code?: string
  invitedUserId?: string
  invitedEmail?: string
  entities?: unknown[]
}
export async function insertTestCommunityInvite(
  options: InsertTestCommunityInviteOptions,
): Promise<CreatedCommunityInvite> {
  const code = options.code ?? createRandomString(8)
  const codeHash = hashToken('community-invite-code', code.toLowerCase())
  const { rows } = await write(
    sql`/* insertTestCommunityInvite */
    INSERT INTO community_invites (community_id, code_hash, invited_user_id, invited_email, invited_by_id)
    VALUES (
      ${options.communityId},
      ${codeHash},
      ${options.invitedUserId ?? null},
      ${options.invitedEmail ?? null},
      ${options.invitedById}
    )
    RETURNING 'community_invite'::text AS __entity_type, *
    `,
  )
  return { ...(rows[0] as CommunityInvite), code }
}
