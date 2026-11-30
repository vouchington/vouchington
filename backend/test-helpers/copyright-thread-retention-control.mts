import { linkTestCopyrightEmailIntake } from './copyright-operational-email-retention.mts'
import { createRetentionMinimalCase } from './services/copyright-notices/retention-minimal-case.mts'
import { createRetentionThreadSeedEmail } from './services/copyright-notices/retention-parsed-email.mts'

/** Give the unheld control one committed reference on an independently owned case. */
export async function createUnheldCopyrightThreadFixture() {
  const { noticeId, initialEmailSesMessageId } = await createRetentionMinimalCase()
  const intake = await createRetentionThreadSeedEmail('thread-new-party-sibling', {
    sesMessageId: initialEmailSesMessageId,
    messageId: `<unheld-thread-${crypto.randomUUID()}@example.test>`,
  })
  await linkTestCopyrightEmailIntake(intake.id, noticeId)
  return { noticeId, intakeId: intake.id }
}
