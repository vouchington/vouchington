import { REVIEW_DISPUTE_HISTORY_RETENTION } from '@data-stores/psql/config-driven/utils/partition-drop-policies'
import { DynamicConfig } from '@data-stores/valkey'
import { getBoundedPositiveIntegerField } from 'valkyries/dynamic-config'

export const REVIEW_DISPUTE_RETENTION_CONFIG_KEY = 'review-dispute-history-retention'
export const reviewDisputeHistoryRetentionConfig = new DynamicConfig({
  key: REVIEW_DISPUTE_RETENTION_CONFIG_KEY,
  fieldTypes: { review_dispute_lifecycle_retention_months: 'number' },
  defaultFields: {
    review_dispute_lifecycle_retention_months: REVIEW_DISPUTE_HISTORY_RETENTION.default,
  },
})

export function getReviewDisputeHistoryRetentionMonths(): number {
  const { minimum, maximum, default: defaultValue } = REVIEW_DISPUTE_HISTORY_RETENTION
  return Math.max(
    minimum,
    getBoundedPositiveIntegerField(
      reviewDisputeHistoryRetentionConfig,
      'review_dispute_lifecycle_retention_months',
      { defaultValue, maxValue: maximum },
    ),
  )
}
