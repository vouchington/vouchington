import { read, type QueryOptions } from '@data-stores/psql'
import { agentModerationMarksProblemSql } from '@data-stores/psql/agent-moderation-sql'
import sql from 'sql-template-strings'
import type { AgentModerationStoredResults } from './results.mts'
import { getModerationWorkLimit } from './work-limits.mts'

export type AgentModerationResult = {
  id: string
  post_id: string
  prompt_id: string
  agent_id: string
  moderator_slug: string | null
  /** The match marks a problem. False for an Approve rule match: the post passed. */
  is_flagged: boolean
  results: AgentModerationStoredResults
  input_sha256: string
  created_at: Date
  updated_at: Date
}

export async function searchPostModerationsByPostIds(
  postIds: string[],
  { query }: Pick<QueryOptions, 'query'> = {},
): Promise<AgentModerationResult[]> {
  if (postIds.length === 0) return []

  const { rows } = await read(
    sql`/* searchPostModerationsByPostIds */
    SELECT am.id, am.post_id, am.prompt_id, am.agent_id,
      encode(am.input_sha256, 'hex') AS input_sha256,
      `.append(agentModerationMarksProblemSql()).append(sql` AS is_flagged,
      am.results, am.created_at, am.updated_at,
      agm.slug AS moderator_slug
    FROM unnest(${[...new Set(postIds)]}::uuid[]) AS requested(post_id)
    CROSS JOIN LATERAL (
      SELECT id, post_id, prompt_id, agent_id, input_sha256,
        is_flagged, rule_question, results, created_at, updated_at
      FROM agent_moderations
      WHERE post_id = requested.post_id AND deleted_at IS NULL
      ORDER BY id DESC
      LIMIT ${getModerationWorkLimit('post_moderations_per_post')}
    ) am
    LEFT JOIN moderator_agents agm ON agm.agent_id = am.agent_id
    ORDER BY am.post_id, am.id DESC
  `),
    { query },
  )

  return rows as AgentModerationResult[]
}
