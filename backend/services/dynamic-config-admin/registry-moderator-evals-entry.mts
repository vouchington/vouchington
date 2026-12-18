import {
  MAX_CLASSIFIER_SLOTS,
  MAX_DISCOVERY_BOOST,
  moderatorEvalsConfig,
} from '@services/evals/moderator-evals-config'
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
        'Require a paid moderator slot for live community classification and enable moderator evaluations. Turning it off stops slot enforcement and hides moderator evaluations.',
    },
    discovery_boost: {
      description:
        'Ranking points for a community with an active classifier slot at the next discovery refresh. Set to zero to disable the boost.',
      minValue: 0,
      maxValue: MAX_DISCOVERY_BOOST,
      integer: true,
    },
    plus_slots: { description: 'Classifier slots per Plus moderator.', ...slotBounds },
    pro_slots: { description: 'Classifier slots per Pro moderator.', ...slotBounds },
  },
})
