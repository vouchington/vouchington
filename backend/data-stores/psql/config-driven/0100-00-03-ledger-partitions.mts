/**
 * Creates monthly children for growth ledgers and decision history.
 */

import { generateMonthlyPartitions } from '@vouchington/postgres/partitions'
import {
  ALL_MONTHLY_PARTITION_TABLES,
  DECISION_HISTORY_PARTITION_TABLES,
  MEMBERSHIP_HISTORY_PARTITION_TABLES,
  MCP_CALL_AUDIT_PARTITION_TABLES,
  REPORTING_SOURCE_PARTITION_TABLES,
  REVIEW_DISPUTE_HISTORY_PARTITION_TABLES,
} from './utils/partition-config.mts'

/** loaded by path by the config-driven migration runner */
export default function createLedgerPartitions(): string {
  return generateMonthlyPartitions({
    tables: [
      ...REPORTING_SOURCE_PARTITION_TABLES,
      ...DECISION_HISTORY_PARTITION_TABLES,
      ...REVIEW_DISPUTE_HISTORY_PARTITION_TABLES,
      ...MEMBERSHIP_HISTORY_PARTITION_TABLES,
      ...MCP_CALL_AUDIT_PARTITION_TABLES,
      ...ALL_MONTHLY_PARTITION_TABLES.filter(
        config => config.table === 'session_referral_attributions',
      ),
    ],
  })
}
