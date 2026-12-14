import { sweepUnlinkedCopyrightEmailIntakes } from '../services/copyright-notices/operational-retention-email-intakes.mts'
import { readCopyrightIntakeRetentionState } from './copyright-email-retention-state.mts'

type SweepTickOptions = Omit<
  Parameters<typeof sweepUnlinkedCopyrightEmailIntakes>[0],
  'maxBatches' | 'intakeIds'
> & { maxTicks: number }

export function sweepCopyrightUnlinkedEmailFirstCommittedPage(
  intakeId: string,
  options: SweepTickOptions,
) {
  return sweepUnlinkedCopyrightEmailIntakes({ ...options, maxBatches: 1, intakeIds: [intakeId] })
}

export async function sweepCopyrightUnlinkedEmailUntilCommitted(
  intakeId: string,
  options: SweepTickOptions,
): Promise<void> {
  for (let tick = 0; tick < options.maxTicks; tick += 1) {
    const result = await sweepCopyrightUnlinkedEmailFirstCommittedPage(intakeId, options)
    if (!result.erased) return
    const retention = await readCopyrightIntakeRetentionState(intakeId)
    if (!retention.hasRawObject) return
  }
  throw new Error(`Unlinked copyright email intake ${intakeId} did not complete`)
}
