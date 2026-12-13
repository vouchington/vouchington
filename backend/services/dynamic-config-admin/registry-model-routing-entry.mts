import {
  DIRECT_SERVICE_SLUGS,
  PROMPT_SERVICE_SLUGS,
  promptModelFields,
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
  ...PROMPT_SERVICE_SLUGS.flatMap(slug => {
    const { modelClass, modelVersion } = promptModelFields(slug)
    return [
      [
        modelClass,
        {
          description: `Override ${slug} with a priced class such as openai/luna. Clear this class to reset both fields to the active prompt revision in the admin console.`,
        },
      ],
      [
        modelVersion,
        {
          description: `Optional version for the ${slug} override, such as 6 for openai/luna. Leave blank for the newest priced release of the override class.`,
        },
      ],
    ]
  }),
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
