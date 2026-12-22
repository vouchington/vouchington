import { write, type QueryExecutor } from '@data-stores/psql'
import { resolveTextPromptModel } from '@modules/model-providers/prompt-model'
import { PROMPT_SERVICE_SLUGS, type PromptServiceSlug } from '@modules/model-providers/routing'
import sql from 'sql-template-strings'

class PromptConflict extends Error {
  readonly status = 409
}

// The insert depends on retiring exactly the revision the operator inspected.
// A concurrent publication changes the UPDATE predicate. An insert failure rolls back both writes.
export async function publishAgentPrompt(
  input: {
    slug: PromptServiceSlug
    expectedId: string
    prompt: string
    modelClass: string
    modelVersion: string | null
  },
  query: QueryExecutor = write,
) {
  const { slug, expectedId, prompt, modelClass } = input
  if (!PROMPT_SERVICE_SLUGS.includes(slug) || !prompt.trim())
    throw new TypeError('Expected an agent and nonblank instructions')
  const pin = input.modelVersion?.trim() || null
  const selection = resolveTextPromptModel(modelClass, pin)
  const { rows } = await query<{ id: string }>(sql`/* publishAgentPrompt */
 WITH retired AS (
 UPDATE classifier_prompt_versions pv SET deactivated_at=CURRENT_TIMESTAMP
 FROM classifiers c
 WHERE pv.id=${expectedId} AND pv.classifier_id=c.id AND c.slug=${slug}
 AND c.activated_at IS NOT NULL AND c.deactivated_at IS NULL AND c.deleted_at IS NULL
 AND pv.activated_at IS NOT NULL AND pv.deactivated_at IS NULL AND pv.deleted_at IS NULL
 RETURNING pv.classifier_id,pv.default_lower_threshold,pv.default_upper_threshold
 )
 INSERT INTO classifier_prompt_versions
 (classifier_id,prompt,model_class,model_version,default_lower_threshold,default_upper_threshold,activated_at)
 SELECT classifier_id,${prompt},${modelClass}::classifier_model_classes,${pin},
 default_lower_threshold,default_upper_threshold,CURRENT_TIMESTAMP FROM retired
 RETURNING id`)
  const revision = rows[0]
  if (!revision)
    throw new PromptConflict(
      '409: active prompt changed or unavailable. Inspect it before publishing.',
    )
  return { promptVersionId: revision.id, defaultSelection: selection }
}
