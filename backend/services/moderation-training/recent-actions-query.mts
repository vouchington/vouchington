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
  const query = sql`/* searchRecentAutomodActions */
    WITH recent AS (`
    .append(communityPromptAutomodBranch(communityId, windowHours))
    .append(sql`
      UNION ALL`)
    .append(agentModerationAutomodBranch(communityId, windowHours))
    .append(sql`
      UNION ALL`)
    .append(clearanceRejectionAutomodBranch(communityId, windowHours))
    .append(sql`
      UNION ALL`)
    .append(spamDetectionAutomodBranch(communityId, windowHours)).append(sql`
    ),
    filtered AS (
      SELECT *
      FROM recent
      WHERE (${sourceType}::text IS NULL OR source_type::text = ${sourceType})
        AND (${postType}::text IS NULL OR post_type::text = ${postType})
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
