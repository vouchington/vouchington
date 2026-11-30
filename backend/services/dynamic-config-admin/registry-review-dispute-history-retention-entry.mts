import { REVIEW_DISPUTE_HISTORY_RETENTION } from '@data-stores/psql/config-driven/utils/partition-drop-policies'
import {
  REVIEW_DISPUTE_RETENTION_CONFIG_KEY,
  reviewDisputeHistoryRetentionConfig,
} from '@services/data-retention/review-dispute-history-config'
import { defineDynamicConfigNamespace } from 'valkyries/dynamic-config'

export const reviewDisputeHistoryRetentionRegistryEntry = defineDynamicConfigNamespace({
  namespace: REVIEW_DISPUTE_RETENTION_CONFIG_KEY,
  label: 'Review dispute audit retention',
  description: 'Sets the review dispute audit partition age in calendar months.',
  config: reviewDisputeHistoryRetentionConfig,
  access: { update_roles: ['developer'] },
  fields: {
    review_dispute_lifecycle_retention_months: {
      description: 'Minimum age of the newest timestamp in a month before it can retire.',
      minValue: REVIEW_DISPUTE_HISTORY_RETENTION.minimum,
      maxValue: REVIEW_DISPUTE_HISTORY_RETENTION.maximum,
      integer: true,
    },
  },
})
