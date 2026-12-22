import { write, type QueryExecutor } from '@data-stores/psql'
import { resolveTextPromptModel } from '@modules/model-providers/prompt-model'
import { loadPromptModelOverride } from '@services/ai-usage/model-routing-config'
import type { PromptServiceSlug } from '@modules/model-providers/routing'
import sql from 'sql-template-strings'

export async function getActiveAgentPrompt(slug: PromptServiceSlug, query: QueryExecutor = write) {
  const { rows } = await query<{
    classifier_id: string
    prompt_version_id: string
    prompt: string
    model_class: string
    model_version: string | null
  }>(sql`/* getActiveAgentPrompt */
    SELECT c.id AS classifier_id, pv.id AS prompt_version_id, pv.prompt, pv.model_class, pv.model_version
    FROM classifiers c
    JOIN classifier_prompt_versions pv ON pv.classifier_id = c.id
    WHERE c.slug = ${slug}
      AND c.activated_at IS NOT NULL AND c.deactivated_at IS NULL AND c.deleted_at IS NULL
      AND pv.activated_at IS NOT NULL AND pv.deactivated_at IS NULL AND pv.deleted_at IS NULL
  `)
  const row = rows[0]
  if (!row) throw new Error(`No active prompt for ${slug}`)
  return {
    classifierId: row.classifier_id,
    promptVersionId: row.prompt_version_id,
    prompt: row.prompt,
    selection:
      (await loadPromptModelOverride(slug)) ??
      resolveTextPromptModel(row.model_class, row.model_version),
  }
}
