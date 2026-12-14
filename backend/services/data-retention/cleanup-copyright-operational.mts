import {
  sweepCopyrightOperationalRetention,
  sweepUnlinkedCopyrightEmailIntakes,
  sweepCopyrightReceiptReviews,
} from '@services/copyright-notices'
import {
  getDataRetentionLimits,
  readDataRetentionField,
  type DataRetentionLimits,
} from './config.mts'
import { cleanupCopyrightAiRuns } from './cleanup-copyright-ai-runs.mts'
import type { DataRetentionCleanupResult } from './cleanup-run-result.mts'

export type CopyrightRetentionFamily =
  | 'copyrightGuestCapabilities'
  | 'copyrightUnlinkedEmailIntakes'
  | 'copyrightReceiptReviews'
  | 'copyrightAiRuns'

type CopyrightRetentionCleanupResult = Partial<
  Pick<DataRetentionCleanupResult, CopyrightRetentionFamily>
>

/** A continuation runs only the copyright families that reached their last page cap. */
export async function runCopyrightOperationalRetentionCleanup(
  options: {
    activeFamilies?: readonly CopyrightRetentionFamily[]
    limits?: DataRetentionLimits
    guestCapabilityIds?: readonly string[]
    unlinkedEmailIntakeIds?: readonly string[]
    now?: Date
  } = {},
): Promise<CopyrightRetentionCleanupResult> {
  const limits = options.limits ?? getDataRetentionLimits()
  const active = (family: CopyrightRetentionFamily) =>
    options.activeFamilies === undefined || options.activeFamilies.includes(family)
  const result: CopyrightRetentionCleanupResult = {}
  if (active('copyrightGuestCapabilities'))
    result.copyrightGuestCapabilities = await sweepCopyrightOperationalRetention(
      'guest_capabilities',
      {
        ...limits,
        retentionDays: readDataRetentionField('copyright_guest_capability_days'),
        recordIds: options.guestCapabilityIds,
        now: options.now,
      },
    )
  if (active('copyrightUnlinkedEmailIntakes'))
    result.copyrightUnlinkedEmailIntakes = await sweepUnlinkedCopyrightEmailIntakes({
      childLimit: limits.batchSize,
      maxBatches: limits.maxBatches,
      retentionDays: readDataRetentionField('copyright_unlinked_email_intake_days'),
      intakeIds: options.unlinkedEmailIntakeIds,
      now: options.now,
    })
  if (active('copyrightReceiptReviews'))
    result.copyrightReceiptReviews = await sweepCopyrightReceiptReviews(limits)
  if (active('copyrightAiRuns'))
    result.copyrightAiRuns = await cleanupCopyrightAiRuns({
      ...limits,
      retentionDays: readDataRetentionField('copyright_ai_run_days'),
      now: options.now,
    })
  return result
}
