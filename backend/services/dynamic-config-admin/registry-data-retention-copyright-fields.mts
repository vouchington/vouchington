import {
  COPYRIGHT_TRUSTED_FLAGGER_CHANGE_RETENTION_DAYS,
  DATA_RETENTION_MAX_VALUES,
} from '@services/data-retention/config'

export const dataRetentionCopyrightFields = {
  copyright_guest_capability_days: {
    description: 'Keep expired unused copyright guest capabilities for this many days.',
    minValue: 1,
    maxValue: DATA_RETENTION_MAX_VALUES.copyright_guest_capability_days,
    integer: true,
  },
  copyright_unlinked_email_intake_days: {
    description:
      'Keep unlinked copyright email intakes after their last activity for this many days.',
    minValue: 1,
    maxValue: DATA_RETENTION_MAX_VALUES.copyright_unlinked_email_intake_days,
    integer: true,
  },
  copyright_ai_run_days: {
    description:
      'Keep unreviewed output on linked email intakes and payloadless AI admissions without a stored result for this many days.',
    minValue: 1,
    maxValue: DATA_RETENTION_MAX_VALUES.copyright_ai_run_days,
    integer: true,
  },
  copyright_trusted_flagger_change_retention_days: {
    description:
      'Minimum age in days after supersession before deleting an older copyright trusted-flagger status change.',
    minValue: COPYRIGHT_TRUSTED_FLAGGER_CHANGE_RETENTION_DAYS.minimum,
    maxValue: COPYRIGHT_TRUSTED_FLAGGER_CHANGE_RETENTION_DAYS.maximum,
    integer: true,
  },
} as const
