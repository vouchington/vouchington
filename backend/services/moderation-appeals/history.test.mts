import { describe, expect, it } from 'vitest'
import {
  commitAppealNoteDuringDraftEditForTest,
  createStaffResolutionFixture,
  readStaffResolutionState,
  readStaffDraftHistory,
} from '@voucha/test-helpers/staff-resolution-history'
import { rejectPostgresWriteForTest } from '@voucha/test-helpers/injected-failures'
import { beforePostgresTransactionQueryForTest } from '@voucha/test-helpers/injected-postgres-transactions'
import { searchModeratorActions } from '@services/moderator-actions'
import { approveModerationAppeal } from './approve-appeal.mts'
import { resolveModerationAppealAccept, resolveModerationAppealReduce } from './resolve.mts'
import { dismissModerationAppeal } from './dismiss-appeal.mts'
import { updateModerationAppealDraft as updateDraft } from './update-appeal-draft.mts'

const acceptAsStaff = (actorId: string, id: string, evidence: 'staff_or_user') =>
  resolveModerationAppealAccept({ id: actorId, roles: [] }, id, evidence)

describe('moderation-appeals staff history', () => {
  const resolutions = [
    { name: 'accept', run: acceptAsStaff, action: 'resolve_appeal' },
    { name: 'reduce', run: resolveModerationAppealReduce, action: 'resolve_appeal' },
    { name: 'dismiss', run: dismissModerationAppeal, action: 'dismiss_appeal' },
  ] as const

  it.each(resolutions)('$name records history with the resolution', async ({ run, action }) => {
    const { actorId, id } = await createStaffResolutionFixture('appeal')
    await run(actorId, id, 'staff_or_user')
    expect((await readStaffResolutionState('appeal', id)).resolved_at).not.toBeNull()
    expect((await searchModeratorActions({ actorId })).results).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ action_type: action, moderation_appeal_id: id }),
      ]),
    )
  })

  it.each(resolutions)('$name rolls back when audit insertion fails', async ({ run }) => {
    const { actorId, id } = await createStaffResolutionFixture('appeal')
    const before = await readStaffResolutionState('appeal', id)
    const restore = rejectPostgresWriteForTest(
      '/* recordModeratorAction',
      new Error('staff history rejected for test'),
      values => values.some(value => typeof value === 'string' && value.includes(actorId)),
    )
    try {
      await expect(run(actorId, id, 'staff_or_user')).rejects.toThrow('staff history rejected')
    } finally {
      restore()
    }
    expect(await readStaffResolutionState('appeal', id)).toEqual(before)
    expect((await searchModeratorActions({ actorId })).results).toEqual([])
  })

  it('draft history retains replaced text', async () => {
    const { actorId, id } = await createStaffResolutionFixture('appeal', false)
    await updateDraft(actorId, id, {
      publicResponse: 'Original response',
      internalNotes: 'Original note',
    })
    await updateDraft(actorId, id, { publicResponse: 'Revised response' })
    expect(await readStaffDraftHistory('appeal', id)).toEqual({
      before: { public_response: 'Original response', internal_notes: 'Original note' },
      after: { public_response: 'Revised response', internal_notes: 'Original note' },
    })
  })
  it('audits the row version actually replaced by an overlapping edit', async () => {
    const { actorId, id } = await createStaffResolutionFixture('appeal', false)
    await updateDraft(actorId, id, {
      publicResponse: 'Original response',
      internalNotes: 'Original note',
    })

    await commitAppealNoteDuringDraftEditForTest(id, 'Concurrent note', () =>
      updateDraft(actorId, id, { publicResponse: 'Revised response' }),
    )

    expect(await readStaffResolutionState('appeal', id)).toMatchObject({
      public_response: 'Revised response',
      internal_notes: 'Concurrent note',
    })
    expect(await readStaffDraftHistory('appeal', id)).toEqual({
      before: { public_response: 'Original response', internal_notes: 'Concurrent note' },
      after: { public_response: 'Revised response', internal_notes: 'Concurrent note' },
    })
  })

  it('restores approval and draft text when writing the edit and audit entry fails', async () => {
    const { actorId, id } = await createStaffResolutionFixture('appeal', false)
    await updateDraft(actorId, id, { publicResponse: 'Approved response' })
    await approveModerationAppeal(actorId, id, 'Approved response')
    const before = await readStaffResolutionState('appeal', id)
    const history = await readStaffDraftHistory('appeal', id)
    const failure = new Error('test draft write failure')
    const restore = beforePostgresTransactionQueryForTest(
      '/* updateModerationAppealDraft.applyText */',
      values => values.includes(id),
      async () => {
        throw failure
      },
    )
    try {
      await expect(
        updateDraft(actorId, id, { publicResponse: 'Uncommitted response' }),
      ).rejects.toBe(failure)
    } finally {
      restore()
    }
    await expect(readStaffResolutionState('appeal', id)).resolves.toEqual(before)
    await expect(readStaffDraftHistory('appeal', id)).resolves.toEqual(history)
  })
})
