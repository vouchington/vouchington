import { write } from '@data-stores/psql'
import { createParsedCopyrightEmailIntake } from '@voucha/test-helpers/copyright-email-intake-fixtures'
import { readTestOwnedCopyrightSweepIds } from '@voucha/test-helpers/services/copyright-notices/sweep-ids'
import sql from 'sql-template-strings'
import { describe, expect, it } from 'vitest'
import {
  reconcileCopyrightStaffEmailQueueStates,
  searchCopyrightStaffEmailQueueIntakeIds,
} from './staff-email-queue-reconcile.mts'

type QueueRow = {
  id: string
  is_visible: boolean
  is_awaiting_review: boolean
  has_failed_rejection_reply: boolean
  has_failed_information_reply: boolean
  xmin: string
}

async function readQueueRows(ids: string[]): Promise<QueueRow[]> {
  const { rows } = await write<QueueRow>(sql`/* readTestCopyrightStaffEmailQueueRows */
    SELECT id, is_visible, is_awaiting_review, has_failed_rejection_reply,
      has_failed_information_reply, xmin::text AS xmin
    FROM copyright_notice_email_intake_queue_states WHERE id = ANY(${ids}::uuid[]) ORDER BY id
  `)
  return rows
}

describe('copyright staff email queue reconcile', () => {
  it('pages live intakes whether or not they have a projection row', async () => {
    const intake = await createParsedCopyrightEmailIntake()
    await write(sql`/* deleteTestCopyrightStaffEmailQueueRow */
      DELETE FROM copyright_notice_email_intake_queue_states WHERE id = ${intake.id}`)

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
    await write(sql`/* deleteTestCopyrightStaffEmailQueueRow */
      DELETE FROM copyright_notice_email_intake_queue_states WHERE id = ${missing.id}`)
    await write(sql`/* staleTestCopyrightStaffEmailQueueRow */
      UPDATE copyright_notice_email_intake_queue_states
      SET is_awaiting_review = false, has_failed_rejection_reply = true, is_visible = false
      WHERE id = ${stale.id}`)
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

  it('does nothing for an empty page', async () => {
    await expect(reconcileCopyrightStaffEmailQueueStates([])).resolves.toBe(0)
  })
})
