import {
  deleteCopyrightStaffEmailQueueRowsForTest,
  failCopyrightStaffEmailQueueInformationReplyForTest,
  readCopyrightStaffEmailQueueRowsForTest as readQueueRows,
  staleCopyrightStaffEmailQueueRowForTest,
} from '@voucha/test-helpers/copyright-staff-email-queue-projection'
import { createParsedCopyrightEmailIntake } from '@voucha/test-helpers/copyright-email-intake-fixtures'
import { readTestOwnedCopyrightSweepIds } from '@voucha/test-helpers/services/copyright-notices/sweep-ids'
import { describe, expect, it } from 'vitest'
import {
  reconcileCopyrightStaffEmailQueueStates,
  searchCopyrightStaffEmailQueueIntakeIds,
} from './staff-email-queue-reconcile.mts'

describe('copyright staff email queue reconcile', () => {
  it('pages live intakes whether or not they have a projection row', async () => {
    const intake = await createParsedCopyrightEmailIntake()
    await deleteCopyrightStaffEmailQueueRowsForTest([intake.id])

    await expect(
      readTestOwnedCopyrightSweepIds(searchCopyrightStaffEmailQueueIntakeIds, intake.id),
    ).resolves.toEqual([intake.id])
  })

  it('inserts missing rows, repairs stale rows, and changes nothing on a second run', async () => {
    const missing = await createParsedCopyrightEmailIntake()
    const stale = await createParsedCopyrightEmailIntake()
    const current = await createParsedCopyrightEmailIntake()
    const ids = [missing.id, stale.id, current.id].toSorted()
    const expected = await readQueueRows(ids)
    expect(expected.map(row => row.is_awaiting_review)).toEqual([true, true, true])

    // Old code never maintains the projection: one row is absent, one keeps a stale review bit
    // and lacks its failed-reply bit.
    await deleteCopyrightStaffEmailQueueRowsForTest([missing.id])
    await staleCopyrightStaffEmailQueueRowForTest(stale.id)
    const before = await readQueueRows([current.id])

    await expect(reconcileCopyrightStaffEmailQueueStates(ids)).resolves.toBe(2)

    const repaired = await readQueueRows(ids)
    expect(repaired.map(({ xmin: _xmin, ...row }) => row)).toEqual(
      expected.map(({ xmin: _xmin, ...row }) => row),
    )
    // The row that already matched was not rewritten.
    expect(repaired.find(row => row.id === current.id)?.xmin).toBe(before[0]!.xmin)

    await expect(reconcileCopyrightStaffEmailQueueStates(ids)).resolves.toBe(0)
    await expect(readQueueRows(ids)).resolves.toEqual(repaired)
  })

  it('repairs a row whose only stale fact is the failed information reply', async () => {
    const intake = await createParsedCopyrightEmailIntake()
    const [expected] = await readQueueRows([intake.id])
    await failCopyrightStaffEmailQueueInformationReplyForTest(intake.id)

    await expect(reconcileCopyrightStaffEmailQueueStates([intake.id])).resolves.toBe(1)

    const [repaired] = await readQueueRows([intake.id])
    expect(repaired?.has_failed_information_reply).toBe(false)
    expect({ ...repaired, xmin: undefined }).toEqual({ ...expected, xmin: undefined })
  })

  it('does nothing for an empty page', async () => {
    await expect(reconcileCopyrightStaffEmailQueueStates([])).resolves.toBe(0)
  })
})
