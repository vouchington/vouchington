import { describe, expect, it } from 'vitest'
import {
  deleteArtifactWithoutPurge,
  eraseArtifactPointer,
  retireLinkedLifecycleChanges,
  insertCopyrightArtifactWithoutStorageObject,
  insertCopyrightIntakeWithoutStorageObject,
} from '@voucha/test-helpers/copyright-storage-object-guard'
import { createRetentionMinimalCase } from '@voucha/test-helpers/services/copyright-notices/retention-minimal-case'
import { recordThreadedCopyrightEmail } from '@voucha/test-helpers/services/copyright-notices/email-thread-cases'

describe('copyright stored-original guards', () => {
  it('allows erasure to clear only the artifact storage pointer', async () => {
    const { noticeId } = await createRetentionMinimalCase({ artifacts: 1 })
    expect(await eraseArtifactPointer(noticeId)).toEqual([{ storage_object_id: null }])
  })

  it('rejects artifact deletion outside a case purge', async () => {
    const { noticeId } = await createRetentionMinimalCase({ artifacts: 1 })
    await expect(deleteArtifactWithoutPurge(noticeId)).rejects.toMatchObject({
      code: '23514',
      message: 'copyright legal receipt and evidence records are immutable',
    })
  })

  it('rejects caseless retirement of lifecycle changes linked to a notice', async () => {
    const { noticeId } = await createRetentionMinimalCase({ artifacts: 1 })
    await expect(retireLinkedLifecycleChanges(noticeId)).rejects.toMatchObject({
      code: '23514',
      message: 'copyright legal receipt and evidence records are immutable',
    })
  })

  it('rejects artifact metadata without a stored object', async () => {
    const entry = await createRetentionMinimalCase({ artifacts: 1 })
    await expect(insertCopyrightArtifactWithoutStorageObject(entry.noticeId)).rejects.toMatchObject(
      {
        code: '23514',
      },
    )
  })

  it('rejects an email intake without its original MIME object', async () => {
    const intake = await recordThreadedCopyrightEmail({ messageId: null, replyReferences: [] })
    await expect(insertCopyrightIntakeWithoutStorageObject(intake.intakeId)).rejects.toMatchObject({
      code: '23514',
    })
  })
})
