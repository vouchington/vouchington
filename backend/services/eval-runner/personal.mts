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
import { requestEvalRun } from './admission.mts'

export function storeCredential(actor: string, provider: PersonalProvider, key: string) {
  return savePersonalKey(actor, provider, key, (name, value) =>
    validatePersonalCredential({ provider: name, model: personalModels[name] }, value),
  )
}

export async function personalOptions(actor: string, communityId: string) {
  await authorizeEvalScope(actor, communityId)
  const keys = await listPersonalKeys(actor)
  const { rows } = await write<{
    id: string
    prompt_id: string
    model_class: string
    model_version: string | null
  }>(
    `/* personalEvalOptions */
 SELECT s.id,p.id AS prompt_id,p.model_class,p.model_version
 FROM eval_sets s JOIN classifier_prompt_versions p ON p.classifier_id=s.classifier_id
 WHERE s.community_id=$1 AND s.grader_kind='classifier'
 AND p.activated_at IS NOT NULL AND p.deactivated_at IS NULL AND p.deleted_at IS NULL
 ORDER BY s.id DESC LIMIT 50`,
    [communityId],
  )
  return {
    keys,
    models: personalModels,
    sets: rows.map(({ id, prompt_id, model_class, model_version }) => ({
      id,
      prompt_id,
      production: resolvePromptModel(model_class, model_version).model,
    })),
  }
}

export async function startPersonalRun(
  actor: string,
  communityId: string,
  setId: string,
  keyId: string,
) {
  // The admission service authorizes this exact set and checks ownership of the key.
  const { rows } = await write<{ prompt_id: string }>(
    `/* activePersonalEvalPrompt */
  SELECT p.id AS prompt_id FROM eval_sets s
  JOIN classifier_prompt_versions p ON p.classifier_id=s.classifier_id
  WHERE s.id=$1 AND s.community_id=$2 AND s.grader_kind='classifier'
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
  actor: string,
  communityId: string,
  input: { rule: string; text: string; matches: boolean },
) {
  await authorizeEvalScope(actor, communityId)
  assert(input.text.trim() && input.rule.trim(), 400, 'Provide a rule and sample text')
  const classifier = await getActiveClassifierConfigurationBySlugFromPrimary(
    COMMUNITY_MODERATION_CLASSIFIER_SLUG,
  )
  assert(classifier?.candidateKind === 'community_prompt', 409, 'Community moderation unavailable')
  // lock-reason: prevents: restoring creator identity after deletion; writer: deleteUser.
  const { rows } = await write<{ id: string }>(
    `/* createPersonalSuite */
 WITH suite AS (
   INSERT INTO eval_sets(classifier_id,community_id,grader_kind,created_by_id)
   SELECT $1,$2,'classifier',$3 FROM fn_lock_active_user_for_mutation($3)
   WHERE (SELECT count(*) FROM (SELECT 1 FROM eval_sets
     WHERE community_id=$2 AND grader_kind='classifier' LIMIT 50) existing)<50
   RETURNING id
 )
 INSERT INTO eval_cases(eval_set_id,input_snapshot,source_visibility,expected_labels,priority,
 is_required,added_by_id,candidate_snapshot)
 SELECT id,$4::jsonb,'custom',$5::text[],'medium',true,$3,$6::jsonb FROM suite
 RETURNING eval_set_id AS id`,
    [
      classifier.classifierId,
      communityId,
      actor,
      JSON.stringify({ title: '', body: input.text }),
      input.matches ? ['a'] : [],
      JSON.stringify([{ key: 'a', title: '', body: input.rule }]),
    ],
  )
  assert(rows[0], 409, 'Eval suite limit reached')
  return rows[0]
}
