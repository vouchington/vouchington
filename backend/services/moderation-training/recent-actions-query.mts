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
) {
  const windowHours = options.windowHours ?? 48
  const sourceType = options.sourceType ?? null
  const agentSlug = options.agentSlug ?? null
  const postType = options.postType ?? null
  const maxConfidence = options.maxConfidence ?? null
  const branches = [
    ...(sourceType === null || sourceType === 'community_prompt'
      ? [communityPromptAutomodBranch(communityId, windowHours)]
      : []),
    ...(sourceType === null || sourceType === 'agent_moderation'
      ? [agentModerationAutomodBranch(communityId, windowHours)]
      : []),
    ...(sourceType === null || sourceType === 'openai_omni'
      ? [clearanceRejectionAutomodBranch(communityId, windowHours)]
      : []),
    ...(sourceType === null || sourceType === 'spam_detection'
      ? [spamDetectionAutomodBranch(communityId, windowHours)]
      : []),
  ]
  if (branches.length === 0) {
    throw new Error(`Unsupported automod sourceType filter: ${String(sourceType)}`)
  }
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
      WHERE (${postType}::text IS NULL OR post_type::text = ${postType})
        AND (${maxConfidence}::double precision IS NULL OR confidence_score IS NULL OR confidence_score <= ${maxConfidence})`)
  // Gate moderator_slug filter on agentSlug so generic plans do not push ($x IS NULL OR slug = $x) into moderator_agents.
  if (agentSlug !== null) {
    query.append(sql`
        AND moderator_slug = ${agentSlug}`)
  }
  query.append(sql`
    )
    SELECT *
    FROM filtered
  `)
  return query
}
