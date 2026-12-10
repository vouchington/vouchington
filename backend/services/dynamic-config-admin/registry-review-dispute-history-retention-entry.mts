import {
  REVIEW_DISPUTE_HISTORY_RETENTION,
  reviewDisputeHistoryRetentionConfig,
} from '@services/data-retention/review-dispute-history-config'
import { defineDynamicConfigNamespace } from 'valkyries/dynamic-config'

export const reviewDisputeHistoryRetentionRegistryEntry = defineDynamicConfigNamespace({
  namespace: 'review-dispute-history-retention',
  label: 'Review dispute audit retention',
  description: 'Sets the review dispute audit row age in calendar months.',
  config: reviewDisputeHistoryRetentionConfig,
  access: { update_roles: ['developer'] },
  fields: {
    review_dispute_lifecycle_retention_months: {
      description: 'Minimum age of a change before it can retire.',
      minValue: REVIEW_DISPUTE_HISTORY_RETENTION.minimum,
      maxValue: REVIEW_DISPUTE_HISTORY_RETENTION.maximum,
      integer: true,
    },
  },
})
