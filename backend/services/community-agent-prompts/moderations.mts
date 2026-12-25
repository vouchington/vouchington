import { read } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { agentModerationMarksProblemSql } from '@data-stores/psql/agent-moderation-sql'
import { buildPageInfo, decodeScopedUuidCursor } from '@modules/pagination'
import type { PageInfo } from '@voucha/types/pagination'

export type CommunityAgentModerationSummary = {
  id: string
  post_id: string
  community_prompt_id: string
  /** The match marks a problem. False for an Approve rule match: the post passed. */
  is_flagged: boolean
  created_at: Date
}

export async function searchCommunityAgentModerations(
  postId: string,
  communityId: string,
  options: { limit: number; after?: string },
): Promise<{ results: CommunityAgentModerationSummary[]; page_info: PageInfo }> {
  const scope = `community:${communityId.toLowerCase()}:post:${postId.toLowerCase()}:agent-moderations`
  // The first page starts at the nil UUID, below every id, so both pages run one statement.
  const afterId = options.after
    ? decodeScopedUuidCursor(options.after, scope, 'Invalid moderation cursor').id
    : '00000000-0000-0000-0000-000000000000'
  // A result beyond a prompt's page cannot be in the merged page.
  // The single-value prompt range keeps the prompt key in the ordered index walk.
  const fetchLimit = options.limit + 1
  const { rows } = await read<CommunityAgentModerationSummary>(
    sql`/* searchCommunityAgentModerations */
    SELECT
      am.id,
      am.post_id,
      cap.id AS community_prompt_id,
      `.append(agentModerationMarksProblemSql()).append(sql` AS is_flagged,
      am.created_at
    FROM community_agent_prompts cap
    CROSS JOIN LATERAL (
      SELECT am.id, am.post_id, am.is_flagged, am.rule_question, am.created_at
      FROM agent_moderations am
      WHERE am.post_id = ${postId}
        AND am.prompt_id BETWEEN cap.id AND cap.id
        AND am.deleted_at IS NULL
        AND am.id > ${afterId}::uuid
      ORDER BY am.prompt_id ASC, am.id ASC LIMIT (SELECT ${fetchLimit}::bigint)
    ) am
    WHERE cap.community_id = ${communityId}
      AND cap.deleted_at IS NULL
    ORDER BY am.id ASC LIMIT ${fetchLimit}
  `),
  )
  const results = rows.slice(0, options.limit)
  return {
    results,
    page_info: buildPageInfo(results, {
      hasNextPage: rows.length > options.limit,
      getCursor: moderation => ({ id: moderation.id, scope }),
    }),
  }
}
