import { firstSplitConfig } from '@queues/psql/enqueues/first-split-config'
import { defineDynamicConfigNamespace } from 'valkyries/dynamic-config'
export const firstSplitRegistryEntry = defineDynamicConfigNamespace({
  namespace: 'postgresql',
  label: 'First partition split',
  description: 'Controls the first forward split of classifier and export histories.',
  config: firstSplitConfig,
  access: { update_roles: ['developer'] },
  fields: {
    partitionFirstSplitValidateTimeoutMs: {
      description: 'Statement timeout per DEFAULT validation in milliseconds.',
      minValue: 1,
      maxValue: 7200000,
      integer: true,
    },
    partitionFirstSplitMarginMs: {
      description: 'Milliseconds beyond the largest UUIDv7 key before rounding up to midnight UTC.',
      minValue: 1,
      maxValue: 2592000000,
      integer: true,
    },
    partitionFirstSplitSafetyMs: {
      description: 'Milliseconds before the lower bound to release stalled checks.',
      minValue: 1,
      maxValue: 2592000000,
      integer: true,
    },
    partitionFirstSplitRangeDays: {
      description: 'Length of the first range in UTC days.',
      minValue: 1,
      maxValue: 366,
      integer: true,
    },
    partitionFirstSplitLockTimeoutMs: {
      description: 'DDL lock wait in milliseconds.',
      minValue: 1,
      maxValue: 5000,
      integer: true,
    },
    partitionFirstSplitDeferMs: {
      description: 'Delay after a transient conflict in milliseconds.',
      minValue: 1,
      maxValue: 300000,
      integer: true,
    },
  },
})
