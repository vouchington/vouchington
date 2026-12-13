import {
  DIRECT_SERVICE_SLUGS,
  PROMPT_SERVICE_SLUGS,
  promptOverrideFieldName,
  modelFieldName,
  providerFieldName,
} from '@modules/model-providers/routing'
import { modelRoutingConfig } from '@services/ai-usage/model-routing-config'
import { validateModelRoutingConfig } from './registry-ai-usage-validators.mts'
import { defineDynamicConfigNamespace } from 'valkyries/dynamic-config'
import type { DynamicConfigRegistryEntry } from '@vouchington/dynamic-config'

const serviceFields = Object.fromEntries([
  ...DIRECT_SERVICE_SLUGS.flatMap(slug => [
    [
      providerFieldName(slug),
      {
        description: `Provider that runs ${slug}: anthropic, openai or gemini. Switch services to openai when Anthropic's included credits run out; there is no automatic fallback.`,
      },
    ],
    [
      modelFieldName(slug),
      {
        description: `Model that runs ${slug}. It must belong to the provider above and have a price row, or saving is rejected.`,
      },
    ],
  ]),
  ...PROMPT_SERVICE_SLUGS.map(slug => [
    promptOverrideFieldName(slug),
    {
      description: `Override ${slug} with a model class (openai/luna for the latest priced release) or a pinned version (openai/luna:6). Clear to use the active prompt revision.`,
    },
  ]),
])

export const modelRoutingRegistryEntry: DynamicConfigRegistryEntry = defineDynamicConfigNamespace({
  namespace: 'ai-model-routing',
  label: 'AI Model Routing',
  description:
    'Choose service models and override versioned prompt models. Takes effect without a deploy.',
  config: modelRoutingConfig,
  access: { update_roles: ['developer'] },
  fields: serviceFields,
  validate: validateModelRoutingConfig,
})
