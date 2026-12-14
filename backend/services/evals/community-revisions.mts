import type { QueryExecutor } from '@data-stores/psql'
import assert from 'http-assert'

// Revisions are field deltas. Only edits that wrote a question can serve as candidates.
// Keep the revision ID as the score key so two versions of one rule can run side by side.
export async function freezeCommunityRevisions(
  communityId: string,
  ids: string[],
  { query }: { query: QueryExecutor },
) {
  assert(ids.length && new Set(ids).size === ids.length, 400, 'Select distinct prompt revisions')
  const { rows } = await query<{ key: string; candidateId: string; body: string }>(
    `/* freezeCommunityRevisions */
     SELECT r.id AS key, p.id AS "candidateId", r.changes #>> '{prompt,after}' AS body
     FROM community_agent_prompt_revisions r
     JOIN community_agent_prompts p ON p.id=r.community_agent_prompt_id
       AND p.community_id=r.community_id AND p.deleted_at IS NULL
     WHERE r.community_id=$1 AND r.id=ANY($2::uuid[])
       AND jsonb_typeof(r.changes #> '{prompt,after}')='string'
     ORDER BY array_position($2::uuid[],r.id) LIMIT $3`,
    [communityId, ids, ids.length],
  )
  assert(
    rows.length === ids.length && rows.every(row => row.body.trim()),
    409,
    'Prompt revision unavailable',
  )
  return rows.map(row => ({ ...row, title: '' }))
}
