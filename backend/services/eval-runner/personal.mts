import { GEMINI_DECISION_MODEL } from '@modules/structured-decisions'
import { recentPersonalRuns } from './personal-history.mts'
import { addCommunityRevisionCase, type RevisionCaseInput } from '@services/evals'
import { getEvalConfig } from '@services/evals/config'
import { evalPage, evalPageSize } from '@services/evals/pagination'
import { getActiveClassifierConfigurationBySlugFromPrimary } from '@services/classifiers'
import {
  COMMUNITY_MODERATION_CLASSIFIER_SLUG,
  communityRuleQuestion,
} from '@voucha/types/entities/community-moderation-classifier'
import type { CommunityAutomodAction } from '@voucha/types'
import { write } from '@data-stores/psql'
import { resolvePromptModel } from '@modules/model-providers/prompt-model'
import { validatePersonalCredential } from '@modules/model-providers/validate-key'
import { authorizeEvalScope, type EvalActor } from '@services/evals/authorization'
import { EVAL_CASE_RUNS_SQL } from '@services/evals/case-eligibility'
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
        : {
            provider: name,
            model: name === 'gemini' ? GEMINI_DECISION_MODEL : personalModels[name],
          },
      value,
    ),
  )
}

export async function personalOptions(actor: EvalActor, communityId: string, before?: string) {
  await authorizeEvalScope(actor, communityId)
  const limit = evalPageSize()
  const keys = await listPersonalKeys(actor.id)
  const { rows } = await write<{
    id: string
    prompt_id: string
    classifier_slug: string
    created_at: Date
    preview: string | null
    source_visibilities: string[]
    model_class: string
    model_version: string | null
  }>(
    `/* personalEvalOptions */
 SELECT s.id,cl.slug AS classifier_slug,s.created_at,p.id AS prompt_id,p.model_class,p.model_version,summary.source_visibilities,
 (SELECT left(concat_ws(' · ',nullif(c.candidate_snapshot->0->>'body',''),
 nullif(c.input_snapshot->>'title',''),c.input_snapshot->>'body'), 240)
 FROM eval_cases c LEFT JOIN posts p ON p.id=c.source_post_id
 LEFT JOIN rss_feed_items item ON item.id=c.source_rss_feed_item_id
 LEFT JOIN stories story ON story.id=c.source_story_id
 WHERE c.eval_set_id=s.id AND c.archived_at IS NULL AND c.source_visibility IN ('public','custom')
 AND c.source_deleted_at IS NULL AND p.deleted_at IS NULL AND item.deleted_at IS NULL
 AND ${EVAL_CASE_RUNS_SQL}
 ORDER BY c.id LIMIT 1) AS preview
 FROM eval_sets s JOIN classifiers cl ON cl.id=s.classifier_id JOIN classifier_prompt_versions p ON p.classifier_id=s.classifier_id
 CROSS JOIN LATERAL (
   SELECT array_agg(DISTINCT c.source_visibility::text ORDER BY c.source_visibility::text) AS source_visibilities
   FROM eval_cases c LEFT JOIN posts p ON p.id=c.source_post_id
   LEFT JOIN rss_feed_items item ON item.id=c.source_rss_feed_item_id
   LEFT JOIN stories story ON story.id=c.source_story_id
   WHERE c.eval_set_id=s.id AND c.archived_at IS NULL AND ${EVAL_CASE_RUNS_SQL}
   HAVING count(*) BETWEEN 1 AND $4
     AND bool_and(c.source_visibility IN ('public','custom')
       AND c.has_candidates)
 ) summary
 WHERE s.community_id=$1 AND s.archived_at IS NULL AND s.grader_kind='classifier' AND s.id<$2
 AND p.activated_at IS NOT NULL AND p.deactivated_at IS NULL AND p.deleted_at IS NULL
 AND p.model_class IN ('openai/luna','gemini/decision','typesafe/jev')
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
    runs: await recentPersonalRuns(actor.id, communityId),
    models: { openai: 'gpt-6-luna', gemini: GEMINI_DECISION_MODEL, openrouter: 'Prompt model' },
    sets: page.results.map(
      ({
        id,
        classifier_slug,
        created_at,
        preview,
        source_visibilities,
        prompt_id,
        model_class,
        model_version,
      }) => ({
        id,
        classifier_slug,
        created_at,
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
  actor: EvalActor,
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
  return requestEvalRun(actor, {
    evalSetId: setId,
    promptVersionIds: [set.prompt_id],
    attempts: 3,
    byoKeyId: keyId,
  })
}

// Create both rows atomically so a failed case never strands an empty suite.
export async function createPersonalSuite(
  actor: EvalActor,
  communityId: string,
  input:
    | { rule: string; text: string; matches: boolean; automod_action?: CommunityAutomodAction }
    | RevisionCaseInput,
) {
  if (!('revision_ids' in input)) await authorizeEvalScope(actor, communityId)
  const classifier = await getActiveClassifierConfigurationBySlugFromPrimary(
    COMMUNITY_MODERATION_CLASSIFIER_SLUG,
  )
  assert(classifier?.candidateKind === 'community_prompt', 409, 'Community moderation unavailable')
  if ('revision_ids' in input)
    return addCommunityRevisionCase(actor, communityId, classifier.classifierId, input)
  assert(input.text.trim() && input.rule.trim(), 400, 'Provide a rule and sample text')
  // lock-reason: prevents: restoring creator identity after deletion; writer: deleteOwnAccount and deleteUserAsStaff.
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
      actor.id,
      JSON.stringify({ title: '', body: input.text }),
      input.matches ? ['a'] : [],
      JSON.stringify([
        {
          key: 'a',
          title: '',
          body: input.rule,
          ruleQuestion: communityRuleQuestion(input.automod_action ?? 'record_only'),
        },
      ]),
    ],
  )
  assert(rows[0], 409, 'Eval suite unavailable')
  return rows[0]
}
