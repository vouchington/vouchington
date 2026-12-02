import { read, type QueryOptions } from '@data-stores/psql'
import { POST_MODERATION_POLICY_REVISION } from '@voucha/types/entities/post-moderation'
import sql from 'sql-template-strings'

export type PlatformModerationContext = {
  is_flagged: boolean
  /** Category labels from OpenAI omni-moderation results (staff only). */
  categories?: string[]
}

export type AgentModerationContext = {
  slug: string
  is_flagged: boolean
  /** Category labels from agent results (staff only). */
  categories?: string[]
}

export type PostModerationContext = {
  platform_moderation: PlatformModerationContext | null
  agent_moderations: AgentModerationContext[]
  /** Topic slugs added to the post by moderator-agent system users. */
  agent_added_tags: string[]
}

export type PostModerationContextTier = 'staff' | 'public'

/**
 * Returns per-post moderation context for a batch of post IDs.
 *
 * Staff tier includes bounded platform evidence and agent category details.
 * Public tier returns only is_flagged booleans and agent_added_tags.
 */
export async function getPostModerationContextBatch(
  postIds: string[],
  tier: PostModerationContextTier = 'public',
  options: QueryOptions = {},
): Promise<Map<string, PostModerationContext>> {
  if (postIds.length === 0) return new Map()

  const idList = postIds.map(id => sql`${id}::uuid`).reduce((a, b) => a.append(sql`, `).append(b))

  // Fetch the current platform disposition from the immutable moderation ledger.
  const postsQuery = sql`/* getPostModerationContextBatch:posts */
    SELECT
      post.id,
      moderation.disposition AS platform_disposition,
      moderation.evidence AS platform_evidence
    FROM posts post
    LEFT JOIN LATERAL (
      SELECT disposition.disposition, disposition.evidence
      FROM post_moderation_versions version
      JOIN LATERAL (
        SELECT latest.disposition, latest.evidence, latest.id
        FROM post_moderation_dispositions latest
        WHERE latest.version_id = version.id
          AND latest.source = 'openai_omni'
        ORDER BY latest.id DESC
        LIMIT 1
      ) disposition ON true
      WHERE version.post_id = post.id
        AND version.content_sha256 = post.llm_moderation_content_sha256
        AND version.policy_revision = ${POST_MODERATION_POLICY_REVISION}
      ORDER BY version.id DESC
      LIMIT 1
    ) moderation ON true
    WHERE post.id IN (`
  postsQuery.append(idList)
  postsQuery.append(sql`)`)

  // Fetch agent_moderations joined through moderator_agents for slug
  const agentQuery = sql`/* getPostModerationContextBatch:agents */
    SELECT
      am.post_id,
      mo.slug,
      am.is_flagged,
      am.results
    FROM agent_moderations am
    JOIN moderator_agents mo ON mo.agent_id = am.agent_id
    WHERE am.post_id IN (`
  agentQuery.append(idList)
  agentQuery.append(sql`)
      AND am.deleted_at IS NULL
    ORDER BY am.post_id, am.id DESC
  `)

  // Fetch topic slugs added by agents with the moderator role (system users)
  // Agent system users are identified via agents.system_user_id; tags are in
  // relation__post__category__topic via the created_by_id column.
  const tagsQuery = sql`/* getPostModerationContextBatch:tags */
    SELECT DISTINCT
      rpct.subject_id AS post_id,
      t.slug AS topic_slug
    FROM relation__post__category__topic rpct
    JOIN agents ON agents.system_user_id = rpct.created_by_id
    JOIN moderator_agents mod ON mod.agent_id = agents.id
    JOIN topics t ON t.id = rpct.object_id
    WHERE rpct.subject_id IN (`
  tagsQuery.append(idList)
  tagsQuery.append(sql`)
      AND rpct.deleted_at IS NULL
      AND t.deleted_at IS NULL
  `)

  const [postsResult, agentResult, tagsResult] = await Promise.all([
    read(postsQuery, options),
    read(agentQuery, options),
    read(tagsQuery, options),
  ])

  // Build agent_added_tags map
  const tagsByPost = new Map<string, string[]>()
  for (const row of tagsResult.rows as Array<{ post_id: string; topic_slug: string }>) {
    const list = tagsByPost.get(row.post_id) ?? []
    list.push(row.topic_slug)
    tagsByPost.set(row.post_id, list)
  }

  // Build agent moderations map (post_id → array)
  const agentsByPost = new Map<
    string,
    Array<{ slug: string; is_flagged: boolean; results: unknown }>
  >()
  for (const row of agentResult.rows as Array<{
    post_id: string
    slug: string
    is_flagged: boolean
    results: unknown
  }>) {
    const list = agentsByPost.get(row.post_id) ?? []
    list.push(row)
    agentsByPost.set(row.post_id, list)
  }

  const result = new Map<string, PostModerationContext>()

  for (const row of postsResult.rows as Array<{
    id: string
    platform_disposition: 'pass' | 'review' | 'reject' | 'incomplete' | null
    platform_evidence: unknown
  }>) {
    const agentRows = agentsByPost.get(row.id) ?? []

    const platform_moderation: PlatformModerationContext | null =
      row.platform_disposition !== null
        ? {
            is_flagged: row.platform_disposition !== 'pass',
            ...(tier === 'staff'
              ? { categories: extractFlaggedCategories(row.platform_evidence) }
              : {}),
          }
        : null

    const agent_moderations: AgentModerationContext[] = agentRows.map(a => ({
      slug: a.slug,
      is_flagged: a.is_flagged,
      ...(tier === 'staff' ? { categories: extractAgentCategories(a.results) } : {}),
    }))

    result.set(row.id, {
      platform_moderation,
      agent_moderations,
      agent_added_tags: tagsByPost.get(row.id) ?? [],
    })
  }

  // Ensure all requested post IDs have an entry
  for (const postId of postIds) {
    if (!result.has(postId)) {
      result.set(postId, {
        platform_moderation: null,
        agent_moderations: [],
        agent_added_tags: tagsByPost.get(postId) ?? [],
      })
    }
  }

  return result
}

function extractFlaggedCategories(evidence: unknown): string[] {
  if (!evidence || typeof evidence !== 'object' || Array.isArray(evidence)) return []
  const categories = (evidence as Record<string, unknown>)['flagged_categories']
  return Array.isArray(categories)
    ? categories.filter((category): category is string => typeof category === 'string')
    : []
}

function extractAgentCategories(results: unknown): string[] {
  if (!results || typeof results !== 'object') return []
  const r = results as Record<string, unknown>
  if (Array.isArray(r['categories'])) {
    return (r['categories'] as unknown[]).filter((c): c is string => typeof c === 'string')
  }
  return []
}
