import {
  MAX_CLASSIFIER_SLOTS,
  moderatorEvalsConfig,
} from '@services/classifiers/moderator-evals-config'
import { defineDynamicConfigNamespace } from 'valkyries/dynamic-config'

const slotBounds = { minValue: 1, maxValue: MAX_CLASSIFIER_SLOTS, integer: true }

export const moderatorEvalsRegistryEntry = defineDynamicConfigNamespace({
  namespace: 'moderator-evals',
  label: 'Moderator evals and classifier slots',
  description: 'Gate live community classifiers and moderator evaluations on paid moderator slots.',
  config: moderatorEvalsConfig,
  access: { update_roles: ['developer'] },
  fields: {
    enabled: {
      description:
        'Require slots for live community classification and enable moderator evaluations. Keep off until moderator evaluations and quotas are ready.',
    },
    plus_slots: { description: 'Classifier slots per Plus moderator.', ...slotBounds },
    pro_slots: { description: 'Classifier slots per Pro moderator.', ...slotBounds },
  },
})
