import { DynamicConfig } from '@data-stores/valkey'
import {
  DEFAULT_MODEL_SELECTION,
  DIRECT_SERVICE_SLUGS,
  PROMPT_SERVICE_SLUGS,
  promptModelFields,
  resolvePromptOverride,
  type PromptServiceSlug,
  modelFieldName,
  providerFieldName,
  type DirectServiceSlug,
} from '@modules/model-providers/routing'
import type { ModelProvider, ModelSelection } from '@modules/model-providers/types'

export const MODEL_ROUTING_CONFIG_KEY = 'ai-model-routing'

const defaultFields: Record<string, string> = Object.fromEntries([
  ...DIRECT_SERVICE_SLUGS.flatMap(slug => [
    [providerFieldName(slug), DEFAULT_MODEL_SELECTION.provider],
    [modelFieldName(slug), DEFAULT_MODEL_SELECTION.model],
  ]),
  ...PROMPT_SERVICE_SLUGS.flatMap(slug => {
    const { modelClass, modelVersion } = promptModelFields(slug)
    return [
      [modelClass, ''],
      [modelVersion, ''],
    ]
  }),
])
const fieldTypes: Record<string, 'string'> = Object.fromEntries(
  Object.keys(defaultFields).map(name => [name, 'string' as const]),
)

/**
 * Direct routes and optional overrides for versioned prompts. OpenAI calls use the OpenAI API.
 * A DynamicConfig so an operator can switch a service (for example away from Anthropic when its
 * credits run out) without a deploy. The worker or request handler reads a service's setting and
 * passes it to the agent; agents have no hidden default.
 */
export const modelRoutingConfig = new DynamicConfig({
  key: MODEL_ROUTING_CONFIG_KEY,
  fieldTypes,
  defaultFields,
})

/**
 * The stored pair. Saving validates it (see the registry validator): the provider must own the
 * model and the model must have a price row, so a read never needs to repair a selection.
 */
function getServiceModelSelection(slug: DirectServiceSlug): ModelSelection {
  const fields = modelRoutingConfig.getFields()
  return {
    provider: fields[providerFieldName(slug)] as ModelProvider,
    model: fields[modelFieldName(slug)] as string,
  }
}

/**
 * The service's selection once the setting has loaded. A worker or request handler reads it here
 * and passes it to the agent, so a switch in the setting applies to the next call without a deploy.
 */
export async function loadServiceModelSelection(slug: DirectServiceSlug): Promise<ModelSelection> {
  await modelRoutingConfig.waitForInitialization()
  return getServiceModelSelection(slug)
}

export async function loadPromptModelOverride(slug: PromptServiceSlug) {
  await modelRoutingConfig.waitForInitialization()
  return resolvePromptOverride(slug, modelRoutingConfig.getFields())
}
