import { addCommunityRevisionCase, type RevisionCaseInput } from '@services/evals'
import { getEvalConfig } from '@services/evals/config'
import { evalPage, evalPageSize } from '@services/evals/pagination'
import { getActiveClassifierConfigurationBySlugFromPrimary } from '@services/classifiers'
import { COMMUNITY_MODERATION_CLASSIFIER_SLUG } from '@voucha/types/entities/community-moderation-classifier'
import { write } from '@data-stores/psql'
import { resolvePromptModel } from '@modules/model-providers/prompt-model'
import { validatePersonalCredential } from '@modules/model-providers/validate-key'
import { authorizeEvalScope } from '@services/evals/authorization'
import {
  listPersonalKeys,
  personalModels,
  savePersonalKey,
  type PersonalProvider,
} from '@services/evals/provider-keys'
import assert from 'http-assert'
import { requestEvalRun } from '@services/evals/admission'

export function storeCredential(currentUserId: string, provider: PersonalProvider, key: string) {
  return savePersonalKey(currentUserId, provider, key, (name, value) =>
    validatePersonalCredential(
      name === 'openrouter'
        ? { provider: name }
        : { provider: name, model: name === 'gemini' ? 'gemini-decision-1' : personalModels[name] },
      value,
    ),
  )
}

export async function personalOptions(currentUserId: string, communityId: string, before?: string) {
  await authorizeEvalScope(currentUserId, communityId)
  const limit = evalPageSize()
  const keys = await listPersonalKeys(currentUserId)
  const { rows } = await write<{
    id: string
    prompt_id: string
    preview: string | null
    source_visibilities: string[]
    model_class: string
    model_version: string | null
  }>(
    `/* personalEvalOptions */
 SELECT s.id,p.id AS prompt_id,p.model_class,p.model_version,summary.source_visibilities,
 (SELECT left(concat_ws(' · ',nullif(c.candidate_snapshot->0->>'body',''),
 nullif(c.input_snapshot->>'title',''),c.input_snapshot->>'body'), 240)
 FROM eval_cases c LEFT JOIN posts post ON post.id=c.source_post_id
 LEFT JOIN rss_feed_items item ON item.id=c.source_rss_feed_item_id
 WHERE c.eval_set_id=s.id AND c.archived_at IS NULL AND c.source_visibility IN ('public','custom')
 AND c.source_deleted_at IS NULL AND post.deleted_at IS NULL AND item.deleted_at IS NULL
 ORDER BY c.id LIMIT 1) AS preview
 FROM eval_sets s JOIN classifier_prompt_versions p ON p.classifier_id=s.classifier_id
 CROSS JOIN LATERAL (
   SELECT array_agg(DISTINCT c.source_visibility::text ORDER BY c.source_visibility::text) AS source_visibilities
   FROM eval_cases c WHERE c.eval_set_id=s.id AND c.archived_at IS NULL
   HAVING count(*) BETWEEN 1 AND $4
     AND bool_and(c.source_visibility IN ('public','custom')
       AND c.has_candidates)
 ) summary
 WHERE s.community_id=$1 AND s.archived_at IS NULL AND s.grader_kind='classifier' AND s.id<$2
 AND p.activated_at IS NOT NULL AND p.deactivated_at IS NULL AND p.deleted_at IS NULL
 AND p.model_class <> 'claude/haiku'
 ORDER BY s.id DESC LIMIT $3`,
    [
      communityId,
      before ?? 'ffffffff-ffff-ffff-ffff-ffffffffffff',
      limit + 1,
      getEvalConfig().maxCases,
    ],
  )
  const page = evalPage(rows, limit)
  return {
    next_cursor: page.next_cursor,
    keys: keys.filter(key => key.provider !== 'anthropic'),
    runs: await recentPersonalRuns(currentUserId, communityId),
    models: { openai: 'gpt-6-luna', gemini: 'gemini-decision-1', openrouter: 'Prompt model' },
    sets: page.results.map(
      ({ id, preview, source_visibilities, prompt_id, model_class, model_version }) => ({
        id,
        preview,
        source_visibilities,
        prompt_id,
        provider: model_class.split('/')[0],
        production:
          model_class === 'typesafe/jev'
            ? `jev-${model_version?.trim() || '1.13'}`
            : resolvePromptModel(model_class, model_version).model,
      }),
    ),
  }
}

export async function startPersonalRun(
  currentUserId: string,
  communityId: string,
  setId: string,
  keyId: string,
) {
  // The admission service authorizes this exact set and checks ownership of the key.
  const { rows } = await write<{ prompt_id: string }>(
    `/* activePersonalEvalPrompt */
  SELECT p.id AS prompt_id FROM eval_sets s
  JOIN classifier_prompt_versions p ON p.classifier_id=s.classifier_id
  WHERE s.id=$1 AND s.archived_at IS NULL AND s.community_id=$2 AND s.grader_kind='classifier'
    AND p.activated_at IS NOT NULL AND p.deactivated_at IS NULL AND p.deleted_at IS NULL
  LIMIT 1`,
    [setId, communityId],
  )
  const set = rows[0]
  assert(set, 404, 'Eval set unavailable')
  return requestEvalRun(currentUserId, {
    evalSetId: setId,
    promptVersionIds: [set.prompt_id],
    attempts: 3,
    byoKeyId: keyId,
  })
}

// Create both rows atomically so a failed case never strands an empty suite.
export async function createPersonalSuite(
  currentUserId: string,
  communityId: string,
  input: { rule: string; text: string; matches: boolean } | RevisionCaseInput,
) {
  if (!('revision_ids' in input)) await authorizeEvalScope(currentUserId, communityId)
  const classifier = await getActiveClassifierConfigurationBySlugFromPrimary(
    COMMUNITY_MODERATION_CLASSIFIER_SLUG,
  )
  assert(classifier?.candidateKind === 'community_prompt', 409, 'Community moderation unavailable')
  if ('revision_ids' in input)
    return addCommunityRevisionCase(currentUserId, communityId, classifier.classifierId, input)
  assert(input.text.trim() && input.rule.trim(), 400, 'Provide a rule and sample text')
  // lock-reason: prevents: restoring creator identity after deletion; writer: deleteUser.
  const { rows } = await write<{ id: string }>(
    `/* createPersonalSuite */
 WITH suite AS (
   INSERT INTO eval_sets(classifier_id,community_id,grader_kind,created_by_id)
   SELECT $1,$2,'classifier',$3 FROM fn_lock_active_user_for_mutation($3)
   RETURNING id
 )
 INSERT INTO eval_cases(eval_set_id,input_snapshot,source_visibility,expected_labels,priority,
 is_required,added_by_id,has_candidates,candidate_snapshot)
 SELECT id,$4::jsonb,'custom',$5::text[],'medium',true,$3,true,$6::jsonb FROM suite
 RETURNING eval_set_id AS id`,
    [
      classifier.classifierId,
      communityId,
      currentUserId,
      JSON.stringify({ title: '', body: input.text }),
      input.matches ? ['a'] : [],
      JSON.stringify([{ key: 'a', title: '', body: input.rule }]),
    ],
  )
  assert(rows[0], 409, 'Eval suite unavailable')
  return rows[0]
}

// Read active and published runs in one snapshot so publication cannot hide or
// duplicate a job. Return counts only, never worker progress or provider output.
async function recentPersonalRuns(currentUserId: string, communityId: string) {
  const { rows } = await write<{
    id: string
    set_id: string
    model: string
    status: 'queued' | 'running' | 'completed' | 'failed' | 'cancelled'
    passed: number
    failed: number
    errors: number
  }>(
    `/* recentPersonalRuns */
 WITH recent AS (
   SELECT j.id AS job_id, j.id, j.eval_set_id, CASE WHEN j.revision=0 THEN 'queued' ELSE 'running' END AS status,
     j.progress->'arms'->0->>'model' AS model
   FROM eval_jobs j JOIN eval_sets s ON s.id=j.eval_set_id
   WHERE j.requested_by_id=$1 AND s.community_id=$2 AND j.byo_key_id IS NOT NULL
   UNION ALL
   SELECT r.job_id, r.id, r.eval_set_id, r.status::text, NULL FROM eval_runs r
   WHERE r.requested_by_id=$1 AND r.community_id=$2 AND r.byo_key_id IS NOT NULL AND r.job_id IS NOT NULL
   ORDER BY id DESC LIMIT 10
 )
 SELECT r.job_id AS id,r.eval_set_id AS set_id,r.status,coalesce(r.model,arm.model) AS model,
   counts.passed, counts.failed, counts.errors
 FROM recent r LEFT JOIN eval_run_arms arm ON arm.eval_run_id=r.id
 CROSS JOIN LATERAL (
   SELECT (count(*) FILTER (WHERE a.has_passed AND a.error_kind IS NULL))::int AS passed,
     (count(*) FILTER (WHERE NOT a.has_passed AND a.error_kind IS NULL))::int AS failed,
     count(a.error_kind)::int AS errors
   FROM eval_attempts a WHERE a.eval_run_arm_id=arm.id
 ) counts
 ORDER BY r.id DESC LIMIT 10`,
    [currentUserId, communityId],
  )
  return rows
}
