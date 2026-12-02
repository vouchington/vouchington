import type { MonthlyPartitionRetentionOverrides } from '@data-stores/psql/config-driven/utils/resolve-partition-drop-policies'
import {
  dataRetentionConfig,
  getAiUsageRawRetentionDays,
  getMcpCallAuditRetentionDays,
} from './config.mts'
import {
  getReviewDisputeHistoryRetentionMonths,
  reviewDisputeHistoryRetentionConfig,
} from './review-dispute-history-config.mts'

/** Shared loader so monthly partition cleanup and admin status always read the same windows. */
export async function loadMonthlyPartitionRetentionOverrides(): Promise<MonthlyPartitionRetentionOverrides> {
  await Promise.all([
    dataRetentionConfig.waitForInitialization(),
    reviewDisputeHistoryRetentionConfig.waitForInitialization(),
  ])
  return {
    reviewDisputeRetentionMonths: getReviewDisputeHistoryRetentionMonths(),
    mcpCallAuditRetentionDays: getMcpCallAuditRetentionDays(),
    aiUsageRawRetentionDays: getAiUsageRawRetentionDays(),
  }
}
