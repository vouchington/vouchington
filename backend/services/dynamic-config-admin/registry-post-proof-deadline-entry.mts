import { defineDynamicConfigNamespace } from 'valkyries/dynamic-config'
import { postProofDeadlineConfig } from '@services/posts/proof-deadline-config'

export const postProofDeadlineRegistryEntry = defineDynamicConfigNamespace({
  namespace: 'post-proof-deadline-config',
  label: 'Post Proof Deadlines',
  description: 'Controls the suggested and minimum time to submit proof.',
  config: postProofDeadlineConfig,
  access: { update_roles: ['developer'] },
  fields: {
    default_hours: {
      description: 'Suggested proof deadline in hours.',
      integer: true,
      minValue: 1,
      maxValue: 8760,
    },
    minimum_hours: {
      description: 'Minimum proof deadline in hours.',
      integer: true,
      minValue: 1,
      maxValue: 8760,
    },
  },
})
