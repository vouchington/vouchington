import { psql } from '@data-stores/psql'
import { vi } from 'vitest'
import { sweepCopyrightCaseThreads } from '../services/copyright-notices/operational-retention-threading.mts'
import {
  linkTestCopyrightEmailIntake,
  readCopyrightThreadReferenceState,
} from './copyright-operational-email-retention.mts'
import { positionCopyrightOperationalCursor } from './copyright-operational-retention.mts'
import { createRetentionMinimalCase } from './services/copyright-notices/retention-minimal-case.mts'
import { createRetentionThreadSeedEmail } from './services/copyright-notices/retention-parsed-email.mts'

/**
 * Run the unheld control's real sweep at READ COMMITTED. The held case exercises the
 * SERIALIZABLE writer separately. Vitest isolates modules per file. Use only in sequential tests.
 */
export async function eraseUnheldCopyrightThreadFixture(now: Date) {
  const { noticeId, initialEmailSesMessageId } = await createRetentionMinimalCase()
  const intake = await createRetentionThreadSeedEmail('thread-new-party-sibling', {
    sesMessageId: initialEmailSesMessageId,
    messageId: `<unheld-thread-${crypto.randomUUID()}@example.test>`,
  })
  await linkTestCopyrightEmailIntake(intake.id, noticeId)
  await positionCopyrightOperationalCursor('email_thread_references', noticeId)
  const begin = psql.beginTransaction
  const spy = vi.spyOn(psql, 'beginTransaction').mockImplementation(options => {
    const { isolationLevel, ...transactionOptions } = options ?? {}
    return begin(isolationLevel === 'serializable' ? transactionOptions : options)
  })
  try {
    const { deleted } = await sweepCopyrightCaseThreads({
      now,
      replyDays: 180,
      batchSize: 1,
      maxBatches: 100,
    })
    const { referenceCount } = await readCopyrightThreadReferenceState(intake.id)
    return { deleted, referenceCount }
  } finally {
    spy.mockRestore()
  }
}
