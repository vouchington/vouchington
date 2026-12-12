import { EXISTENCE_FILTER_SCENARIO_IDS } from './existence-filter-scenario-ids.mts'
import { CATEGORY_PROJECTION_SCENARIO_IDS } from './category-projection-scenario-ids.mts'
import { MEMBERSHIP_SCENARIO_IDS } from './membership-scenario-ids.mts'

export const AFTER_MEMBERSHIPS_SCENARIO_IDS: readonly string[] = [
  ...EXISTENCE_FILTER_SCENARIO_IDS,
  'ai-usage-tier-existing',
  ...CATEGORY_PROJECTION_SCENARIO_IDS,
  'rss-category-reconciliation-first-at-cap',
  'rss-category-reconciliation-after-at-cap',
  'membership-orphaned-queued-grant-candidates',
  'membership-orphaned-queued-grant-nil-cursor',
  'membership-orphaned-queued-grant-activation',
  ...MEMBERSHIP_SCENARIO_IDS,
]
