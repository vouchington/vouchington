import { expect } from 'vitest'
import { sweepCopyrightCaseThreads } from '../services/copyright-notices/operational-retention-threading.mts'
import { readCopyrightThreadOperationalCursor } from './copyright-operational-retention.mts'
import { readCopyrightThreadReferenceState } from './copyright-operational-email-retention.mts'
import { readCopyrightIntakeRetentionState } from './copyright-email-retention-state.mts'
import { readCopyrightThreadRetirementBound } from './copyright-thread-retention.mts'

type References = Awaited<ReturnType<typeof readCopyrightThreadReferenceState>>
type Cursor = Awaited<ReturnType<typeof readCopyrightThreadOperationalCursor>>

/** Follow the owned proof through committed pages, stopping on a pass or a rolled-back page. */
export async function assertCopyrightThreadProofRestartsForHeldCase(
  noticeId: string,
  intakeId: string,
  references: References,
  now: Date,
): Promise<void> {
  const options = { now, replyDays: 180, batchSize: 1, maxBatches: 1 }
  const ancestorCount = (await readCopyrightIntakeRetentionState(intakeId)).ancestorCount
  let cursor = await readCopyrightThreadOperationalCursor()
  expect(cursor.cursor_legal_phase).toBe('incidents')
  for (let page = 0; page < 100; page += 1) {
    const result = await sweepCopyrightCaseThreads(options)
    if (!result.hasMore) {
      expect(result).toEqual({ scanned: 0, deleted: 0, hasMore: false })
      await assertAbortedCaseThreadPage(noticeId, intakeId, references, cursor, ancestorCount)
      return
    }
    expect(result).toEqual({ scanned: 1, deleted: 0, hasMore: true })
    cursor = await readCopyrightThreadOperationalCursor()
    if (page === 0) expect(cursor.cursor_legal_phase).toBe('submissions')
    if (cursor.cursor_record_id === noticeId) {
      expect(await readCopyrightThreadReferenceState(intakeId)).toEqual(references)
      expect(await readCopyrightThreadRetirementBound(noticeId)).toBeNull()
      return
    }
  }
  throw new Error('Thread proof did not finish for the owned case')
}

export async function assertAbortedCaseThreadPage(
  noticeId: string,
  intakeId: string,
  references: References,
  cursor: Cursor,
  ancestorCount: number,
): Promise<void> {
  expect(await readCopyrightThreadRetirementBound(noticeId)).toBeNull()
  expect(await readCopyrightThreadReferenceState(intakeId)).toEqual(references)
  expect(await readCopyrightThreadOperationalCursor()).toEqual(cursor)
  expect((await readCopyrightIntakeRetentionState(intakeId)).ancestorCount).toBe(ancestorCount)
}

export async function assertIncompleteFinalThreadRun(
  noticeId: string,
  intakeId: string,
  before: References,
  after: References,
  result: { deleted: number; hasMore: boolean },
  cursorBefore: Cursor,
  beforeAncestorCount: number,
): Promise<void> {
  expect(result.hasMore).toBe(false)
  expect(after.referenceCount).toBeGreaterThan(0)
  expect(after.referenceCount).toBeLessThanOrEqual(before.referenceCount)
  expect(await readCopyrightThreadRetirementBound(noticeId)).not.toBeNull()
  expect((await readCopyrightIntakeRetentionState(intakeId)).ancestorCount).toBeLessThanOrEqual(
    beforeAncestorCount,
  )
  if (result.deleted === 0) await assertUnchangedFinalCursor(before, after, cursorBefore)
}

async function assertUnchangedFinalCursor(
  before: References,
  after: References,
  cursorBefore: Cursor,
): Promise<void> {
  expect(after).toEqual(before)
  expect(await readCopyrightThreadOperationalCursor()).toEqual(cursorBefore)
}
