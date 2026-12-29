import {
  membershipWorkConfig,
  membershipAdditionalWorkMaxValues,
  MICROSOFT_STORE_RECOVERY_DAYS,
} from '@services/memberships/work-limits'
import { defineDynamicConfigNamespace } from 'valkyries/dynamic-config'

export const membershipWorkRegistryEntry = defineDynamicConfigNamespace({
  namespace: 'memberships-work-config',
  label: 'Membership processing',
  description:
    'Controls membership expiry normalization, Microsoft Store recovery and renewal notification budgets.',
  config: membershipWorkConfig,
  access: { update_roles: ['developer'] },
  fields: {
    ...Object.fromEntries(
      Object.entries(membershipAdditionalWorkMaxValues).map(([field, maxValue]) => [
        field,
        {
          description: `Membership processing ${field.replaceAll('_', ' ')}.`,
          minValue: 1,
          maxValue,
          integer: true,
        },
      ]),
    ),
    microsoft_store_recovery_days: {
      description:
        'Days to renew keys and check Microsoft Store purchases after their paid-through date. Deleted accounts are excluded immediately.',
      minValue: MICROSOFT_STORE_RECOVERY_DAYS.minimum,
      maxValue: MICROSOFT_STORE_RECOVERY_DAYS.maximum,
      integer: true,
    },
    batch_size: {
      description: 'Maximum rows per page.',
      minValue: 1,
      maxValue: 5000,
      integer: true,
    },
    max_batches_per_run: {
      description:
        'Maximum pages per run; remaining work resumes through durable state or a continuation.',
      minValue: 1,
      maxValue: 2000,
      integer: true,
    },
  },
})
