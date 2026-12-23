import type { QueryExecutor } from '@data-stores/psql'
import type { PlannedCase } from './run-types.mts'

/** The cases a run is admitted over, one past the cap so an oversized suite is refused. */
export async function readAdmissionCases(
  query: QueryExecutor,
  {
    evalSetId,
    pilotCaseId,
    maxCases,
  }: { evalSetId: string; pilotCaseId: string | undefined; maxCases: number },
) {
  const { rows } = await query<
    PlannedCase & {
      source_visibility: string
      has_questions: boolean
      candidate_snapshot: {
        key: string
        candidateId?: string
        criteria?: { value: number; description: string }[]
      }[]
      expected_labels: string[]
    }
  >(
    `/* evalRunnerCases */
     SELECT c.id, c.source_visibility, c.priority, c.is_required AS required,
       c.has_candidates AS has_questions, c.candidate_snapshot, c.expected_labels
     FROM eval_cases c JOIN eval_sets s ON s.id = c.eval_set_id
     LEFT JOIN posts p ON p.id = c.source_post_id
     LEFT JOIN rss_feed_items item ON item.id = c.source_rss_feed_item_id
     LEFT JOIN stories story ON story.id=c.source_story_id
     WHERE c.eval_set_id = $1 AND c.archived_at IS NULL AND s.archived_at IS NULL
       AND (COALESCE(c.source_deleted_at, LEAST(p.deleted_at, item.deleted_at, story.deleted_at), 'infinity'::timestamptz)
            > CURRENT_TIMESTAMP - INTERVAL '90 days')
       AND (s.grader_kind = 'classifier' OR (s.grader_kind IN ('topics', 'story_choice', 'story_post') AND s.community_id IS NULL))
       AND ($2::uuid IS NULL OR c.id = $2)
       -- A community case saved with a question its rule no longer asks is never run again.
       AND (s.community_id IS NULL OR NOT EXISTS (
         SELECT 1 FROM jsonb_to_recordset(c.candidate_snapshot) AS frozen("candidateId" uuid, "ruleQuestion" text)
         JOIN community_agent_prompts rule ON rule.id = frozen."candidateId" AND rule.community_id = s.community_id
         WHERE (rule.automod_action = 'approve') <> (frozen."ruleQuestion" IS NOT DISTINCT FROM 'fits')
       ))
     ORDER BY c.id LIMIT $3`,
    [evalSetId, pilotCaseId ?? null, maxCases + 1],
  )
  return rows
}
