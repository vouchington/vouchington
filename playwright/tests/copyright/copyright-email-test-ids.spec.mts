import { navigateTo } from '../../helpers/hydration.mts'
import { randomBytes } from 'node:crypto'
import { expect, test, type Page } from '../../helpers/test.mts'

import { loginAsMfaUser } from '../../helpers/auth.mts'
import { revealOwnedQueueItem } from '../../helpers/copyright-queue.mts'
import { createTestUser } from '../../../backend/test-helpers/entities/users.mts'
import { createParsedCopyrightEmailIntake } from '../../../backend/test-helpers/copyright-email-intake-fixtures.mts'
import { declineTestCopyrightEmailIntake } from '../../../backend/test-helpers/services/copyright-notices/declined-email-intake.mts'
import {
  copyrightEmailMessageId,
  promoteInitialCopyrightEmail,
  recordThreadedCopyrightEmail,
} from '../../../backend/test-helpers/services/copyright-notices/email-thread-cases.mts'
import { failTestCopyrightDeliveryIntent } from '../../../backend/test-helpers/data-stores/psql/copyright-notice-reads.mts'
import { appendCopyrightEmailIntakeRecommendation } from '../../../backend/services/copyright-notices/email-recommendations.mts'
import { createOutboundCopyrightCorrespondence } from '../../../backend/services/copyright-notices/correspondence.mts'
import {
  claimCopyrightDeliveryIntent,
  createCopyrightDeliveryIntent,
  markCopyrightDeliveryIntentSent,
} from '../../../backend/services/copyright-notices/delivery-intents.mts'

const QUEUE_ENDPOINT = '/api/v1/copyright-email-intakes/review-queue'

async function openQueueItem(page: Page, intakeId: string) {
  const staff = await createTestUser({ administrator: true })
  await loginAsMfaUser(page, staff.id)
  await navigateTo(page, '/copyright/email-review')
  const item = page
    .getByTestId('copyright-email-queue-item-select')
    .and(page.locator(`[data-intake-id="${intakeId}"]`))
  await revealOwnedQueueItem(page, item, QUEUE_ENDPOINT)
  return item
}

test('an email with an agent recommendation lets staff add and remove hosted images', async ({
  page,
}) => {
  const intake = await createParsedCopyrightEmailIntake()
  await appendCopyrightEmailIntakeRecommendation({
    intakeId: intake.id,
    inputSha256: randomBytes(32),
    promptVersion: 'test-v1',
    model: 'test-model',
    structuredOutput: {},
  })
  const item = await openQueueItem(page, intake.id)
  await item.click()
  await page.getByTestId('copyright-email-approval-add-hosted-image').click()
  await expect(
    page.getByTestId('copyright-email-approval-remove-hosted-image').first(),
  ).toBeAttached()
})

test('staff can start and cancel recording an email as legal process', async ({ page }) => {
  const intake = await createParsedCopyrightEmailIntake()
  const item = await openQueueItem(page, intake.id)
  await item.click()
  await page.getByTestId('copyright-email-legal-process-action-open-confirm').click()
  await expect(page.getByTestId('copyright-email-legal-process-action-confirm')).toBeAttached()
  await expect(page.getByTestId('copyright-email-legal-process-action-cancel')).toBeAttached()
})

test('a declined email whose reply failed can be retried after confirming', async ({ page }) => {
  const declined = await declineTestCopyrightEmailIntake()
  await failTestCopyrightDeliveryIntent(declined.intentId)
  const item = await openQueueItem(page, declined.intakeId)
  await page
    .getByRole('listitem')
    .filter({ has: item })
    .getByTestId('copyright-email-reply-retry-open')
    .click()
  await expect(page.getByTestId('copyright-email-reply-retry-confirm')).toBeAttached()
})

test('a reply to a sent case email offers admit and reject correspondence', async ({ page }) => {
  const moderator = await createTestUser({ administrator: true })
  const { noticeId } = await promoteInitialCopyrightEmail({
    moderator,
    messageId: copyrightEmailMessageId(),
  })
  const messageId = await recordSentCaseEmail(noticeId)
  const reply = await recordThreadedCopyrightEmail({
    messageId: copyrightEmailMessageId(),
    inReplyTo: [`<${messageId}>`],
    replyReferences: [`<${messageId}>`],
  })
  expect(reply.match?.noticeId).toBe(noticeId)
  const item = await openQueueItem(page, reply.intakeId)
  await item.click()
  await expect(page.getByTestId('copyright-email-correspondence-actions-admit')).toBeAttached()
  await expect(page.getByTestId('copyright-email-correspondence-actions-reject')).toBeAttached()
})

async function recordSentCaseEmail(noticeId: string) {
  const correspondence = await createOutboundCopyrightCorrespondence({
    noticeId,
    submissionId: null,
    correspondenceKind: 'status_update',
    compositionKind: 'deterministic_template',
    bodyCiphertext: 'v1:status-update',
    draftedById: null,
  })
  const intent = await createCopyrightDeliveryIntent({
    noticeId,
    submissionId: null,
    correspondenceId: correspondence.id,
    recipientUserId: null,
    recipientRole: 'claimant',
    deliveryKind: 'status_update',
    channel: 'email',
    idempotencyKey: `playwright-copyright-${noticeId}`,
    recipientEmail: 'claimant@example.test',
  })
  const claim = await claimCopyrightDeliveryIntent(intent.id)
  if (!claim) throw new Error('Could not claim test email delivery')
  const sesMessageId = `ses-playwright-${noticeId}`
  expect(
    await markCopyrightDeliveryIntentSent({
      intentId: intent.id,
      leaseToken: claim.lease_token,
      sesMessageId,
    }),
  ).toBe(true)
  return sesMessageId
}

test('a reply that matches no case can be associated with a notice by staff', async ({ page }) => {
  const reply = await recordThreadedCopyrightEmail({
    messageId: copyrightEmailMessageId(),
    inReplyTo: [copyrightEmailMessageId()],
    replyReferences: [copyrightEmailMessageId()],
  })
  const item = await openQueueItem(page, reply.intakeId)
  await item.click()
  await expect(
    page.getByTestId('copyright-email-notice-association-associate-notice'),
  ).toBeAttached()
})
