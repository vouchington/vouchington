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
  const options = await personalOptions(actor, communityId)
  const set = options.sets.find(item => item.id === setId)
  assert(set, 404, 'Eval set unavailable')
  return requestEvalRun(actor, {
    evalSetId: set.id,
    promptVersionIds: [set.prompt_id],
    attempts: 3,
    byoKeyId: keyId,
  })
}
