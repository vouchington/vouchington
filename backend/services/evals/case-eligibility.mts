/**
 * Why a run leaves a saved case out. Admission, the case list and the set counts share these, so
 * they cannot disagree. Each fragment reads `eval_cases c`, `posts p`, `rss_feed_items item` and
 * `stories story`.
 */
export type EvalCaseSkipReason = 'source_deleted' | 'rule_action_changed'

// A case stays in runs for 90 days after its source is deleted.
const SOURCE_RETAINED_SQL = `COALESCE(c.source_deleted_at, LEAST(p.deleted_at, item.deleted_at, story.deleted_at), 'infinity'::timestamptz)
  > CURRENT_TIMESTAMP - INTERVAL '90 days'`

// A community case is left out while the question it was saved with and its rule's differ.
const CHANGED_RULES_SQL = `FROM eval_case_community_rules frozen
  JOIN community_agent_prompts rule ON rule.id = frozen.community_agent_prompt_id
  WHERE frozen.eval_case_id = c.id
    AND (rule.automod_action = 'approve') <> (frozen.rule_question = 'fits')`

/** A `WHERE` condition, kept as separate conjuncts so the rule check stays an anti-join. */
export const EVAL_CASE_RUNS_SQL = `(${SOURCE_RETAINED_SQL}) AND NOT EXISTS (SELECT 1 ${CHANGED_RULES_SQL})`

/**
 * The reason a run leaves the case out, or NULL when it runs. The rule check is a scalar subquery,
 * which probes each case by key; an `EXISTS` here could be planned as a hash of every rule row.
 */
export const EVAL_CASE_SKIP_REASON_SQL = `CASE
  WHEN NOT (${SOURCE_RETAINED_SQL}) THEN 'source_deleted'
  WHEN (SELECT true ${CHANGED_RULES_SQL} LIMIT 1) THEN 'rule_action_changed'
END`

/**
 * A select column over `eval_sets s`: how many of a set's cases a run includes and leaves out, and
 * whether every included one may run on a personal key.
 */
export const EVAL_SET_CASE_COUNTS_SQL = `(SELECT jsonb_build_object(
 'case_count', count(*) FILTER (WHERE ${EVAL_CASE_RUNS_SQL}),
 'skipped_case_count', count(*) FILTER (WHERE NOT (${EVAL_CASE_RUNS_SQL})),
 'personal_allowed', COALESCE(bool_and(c.source_visibility IN ('public','custom')) FILTER (WHERE ${EVAL_CASE_RUNS_SQL}),true))
 FROM eval_cases c
 LEFT JOIN posts p ON p.id=c.source_post_id
 LEFT JOIN rss_feed_items item ON item.id=c.source_rss_feed_item_id
 LEFT JOIN stories story ON story.id=c.source_story_id
 WHERE c.eval_set_id=s.id AND c.archived_at IS NULL) AS saved_cases`

export type EvalSetCaseCounts = {
  case_count: number
  skipped_case_count: number
  personal_allowed: boolean
}
