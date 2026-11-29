import sql from 'sql-template-strings'
import type { SearchRecentAutomodActionsOptions } from './types.mts'
import {
  agentModerationAutomodBranch,
  communityPromptAutomodBranch,
} from './recent-actions-prompt-branches.mts'
import {
  clearanceRejectionAutomodBranch,
  spamDetectionAutomodBranch,
} from './recent-actions-clearance-branches.mts'

export function buildRecentAutomodActionsQuery(
  communityId: string,
  options: SearchRecentAutomodActionsOptions,
  queryOptions: { unreviewedOnly?: boolean } = {},
) {
  const windowHours = options.windowHours ?? 48
  const sourceType = options.sourceType ?? null
  const agentSlug = options.agentSlug ?? null
  const postType = options.postType ?? null
  const maxConfidence = options.maxConfidence ?? null
  const branchOptions = { unreviewedOnly: queryOptions.unreviewedOnly ?? false }
  const branches = [
    ...(sourceType === null || sourceType === 'community_prompt'
      ? [communityPromptAutomodBranch(communityId, windowHours, branchOptions)]
      : []),
    ...(sourceType === null || sourceType === 'agent_moderation'
      ? [agentModerationAutomodBranch(communityId, windowHours, branchOptions)]
      : []),
    ...(sourceType === null || sourceType === 'openai_omni'
      ? [clearanceRejectionAutomodBranch(communityId, windowHours, branchOptions)]
      : []),
    ...(sourceType === null || sourceType === 'spam_detection'
      ? [spamDetectionAutomodBranch(communityId, windowHours, branchOptions)]
      : []),
  ]
  const query = sql`/* searchRecentAutomodActions */
    WITH recent AS (`
  for (const [index, branch] of branches.entries()) {
    if (index > 0)
      query.append(sql`
      UNION ALL`)
    query.append(branch)
  }
  query.append(sql`
    ),
    filtered AS (
      SELECT *
      FROM recent
      WHERE true`)
  if (agentSlug !== null) query.append(sql` AND moderator_slug = ${agentSlug}`)
  if (postType !== null) query.append(sql` AND post_type::text = ${postType}`)
  if (maxConfidence !== null)
    query.append(sql` AND (confidence_score IS NULL OR confidence_score <= ${maxConfidence})`)
  query.append(sql`
    )
    SELECT *
    FROM filtered
  `)
  return query
}
