import type { MonthlyPartitionRetentionOverrides } from '@data-stores/psql/config-driven/utils/resolve-partition-drop-policies'
import {
  dataRetentionConfig,
  getAiUsageRawRetentionDays,
  getMcpCallAuditRetentionDays,
} from './config.mts'
/** Shared loader so monthly partition cleanup and admin status always read the same windows. */
export async function loadMonthlyPartitionRetentionOverrides(): Promise<MonthlyPartitionRetentionOverrides> {
  await dataRetentionConfig.waitForInitialization()
  return {
    mcpCallAuditRetentionDays: getMcpCallAuditRetentionDays(),
    aiUsageRawRetentionDays: getAiUsageRawRetentionDays(),
  }
}
