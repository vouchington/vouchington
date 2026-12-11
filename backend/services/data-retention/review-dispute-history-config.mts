import { DynamicConfig } from '@data-stores/valkey'
import { getBoundedPositiveIntegerField } from 'valkyries/dynamic-config'

export const REVIEW_DISPUTE_HISTORY_RETENTION = { minimum: 6, default: 36, maximum: 120 } as const

export const reviewDisputeHistoryRetentionConfig = new DynamicConfig({
  key: 'review-dispute-history-retention',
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
