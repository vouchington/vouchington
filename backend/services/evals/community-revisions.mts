import type { QueryExecutor } from '@data-stores/psql'
import type { CommunityAutomodAction } from '@voucha/types'
import {
  communityRuleQuestion,
  type CommunityRuleQuestion,
} from '@voucha/types/entities/community-moderation-classifier'
import assert from 'http-assert'

type RevisionCandidate = {
  key: string
  candidateId: string
  body: string
  title: string
  ruleQuestion?: CommunityRuleQuestion
}

// Revisions are field deltas. Only edits that wrote a question can serve as candidates.
// Keep the revision ID as the score key so two versions of one rule can run side by side.
export async function freezeCommunityRevisions(
  communityId: string,
  ids: string[],
  { query }: { query: QueryExecutor },
): Promise<RevisionCandidate[]> {
  assert(ids.length && new Set(ids).size === ids.length, 400, 'Select distinct prompt revisions')
  const { rows } = await query<{
    key: string
    candidateId: string
    changes: { prompt?: { after?: unknown } }
    automod_action: CommunityAutomodAction
  }>(
    `/* freezeCommunityRevisions */
     SELECT r.id AS key, p.id AS "candidateId", r.changes, p.automod_action
     FROM community_agent_prompt_revisions r
     JOIN community_agent_prompts p ON p.id=r.community_agent_prompt_id
       AND p.community_id=r.community_id AND p.deleted_at IS NULL
     WHERE r.community_id=$1 AND r.id=ANY($2::uuid[])
     ORDER BY array_position($2::uuid[],r.id) LIMIT $3`,
    [communityId, ids, ids.length],
  )
  assert(rows.length === ids.length, 409, 'Prompt revision unavailable')
  return rows.map(({ key, candidateId, changes, automod_action }) => {
    const body = changes.prompt?.after
    assert(typeof body === 'string' && body.trim(), 409, 'Prompt revision unavailable')
    const candidate = { key, candidateId, body, title: '' }
    // Absent means `breaks`, so only the other question is recorded.
    return communityRuleQuestion(automod_action) === 'fits'
      ? { ...candidate, ruleQuestion: 'fits' }
      : candidate
  })
}
