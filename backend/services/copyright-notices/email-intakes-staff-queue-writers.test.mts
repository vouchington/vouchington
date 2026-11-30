import { beginTransaction } from '@data-stores/psql'
import { createTestUser } from '@voucha/test-helpers'
import { createCommittedCopyrightEmailRoot } from '@voucha/test-helpers/copyright-email-committed-intake'
import { createParsedCopyrightEmailIntake } from '@voucha/test-helpers/copyright-email-intake-fixtures'
import { linkCopyrightEmailIntakeToNotice } from '@voucha/test-helpers/copyright-email-intake-link'
import {
  commitCopyrightEmailReceiptErasureMarker,
  eraseCopyrightEmailIntakeThroughRetention,
  readCopyrightIntakeRetentionState,
} from '@voucha/test-helpers/copyright-email-retention-state'
import { createRetentionParsedEmail } from '@voucha/test-helpers/services/copyright-notices/retention-parsed-email'
import { copyrightEmailPromotionInput } from '@voucha/test-helpers/services/copyright-notices/email-thread-cases'
import { useCopyrightEvidenceBucket } from '@voucha/test-helpers/services/copyright-notices/retention-evidence-bucket'
import { describe, expect, it } from 'vitest'
import { admitCopyrightEmailCorrespondence } from './email-correspondence-admission.mts'
import { rejectCopyrightEmailCorrespondence } from './email-correspondence-rejection.mts'
import { promoteCopyrightEmailIntake } from './email-promotion.mts'
import { searchCopyrightStaffEmailIntakes } from './read-models-staff-email-intakes.mts'
import { eraseCopyrightCaseEvidencePage } from './retention-case-purge-evidence.mts'

type Moderator = Awaited<ReturnType<typeof createTestUser>>

/** The staff queue members among the given intakes, read through the real search. */
async function queuedAmong(moderator: Moderator, intakeIds: string[]): Promise<string[]> {
  const { intakes, hasNextPage } = await searchCopyrightStaffEmailIntakes(moderator, {
    limit: intakeIds.length,
    intakeIds,
  })
  expect(hasNextPage).toBe(false)
  return intakes.map(intake => intake.id)
}

type EvidenceOwner = Parameters<typeof eraseCopyrightCaseEvidencePage>[4]

/** Walk the production case-purge evidence pages over the case's email intakes. */
async function unlinkCaseEmailEvidence(noticeId: string): Promise<void> {
  let sourceIndex = 1
  let afterId: string | null = null
  let owner: EvidenceOwner
  for (let tick = 0; tick < 60; tick += 1) {
    await using transaction = await beginTransaction()
    const page = await eraseCopyrightCaseEvidencePage(
      transaction,
      noticeId,
      sourceIndex,
      afterId,
      owner,
      20,
    )
    await transaction.commit()
    if (page.nextSourceIndex > 1) return
    sourceIndex = page.nextSourceIndex
    afterId = page.nextId
    owner = page.evidenceOwner
  }
  throw new Error(`Copyright case ${noticeId} evidence was not unlinked in 60 pages`)
}

describe('staff email queue membership follows each real writer', () => {
  const bucket = useCopyrightEvidenceBucket()

  /** A moderator, an anchor case, and two pending thread-linked replies to that case. */
  async function createPendingThreadReplies() {
    const moderator = await createTestUser({ extraRoles: ['moderator'] })
    const root = await createCommittedCopyrightEmailRoot(moderator.id)
    const [decided, untouched] = await Promise.all(
      [0, 1].map(async () => {
        const reply = await createParsedCopyrightEmailIntake()
        await linkCopyrightEmailIntakeToNotice({
          intakeId: reply.id,
          noticeId: root.noticeId,
          linkKind: 'thread',
        })
        return reply
      }),
    )
    return { moderator, root, decided: decided!, untouched: untouched! }
  }

  it('removes an approved intake and keeps the undecided one', async () => {
    const moderator = await createTestUser({ extraRoles: ['moderator'] })
    const approved = await createParsedCopyrightEmailIntake()
    const waiting = await createParsedCopyrightEmailIntake()
    const ids = [approved.id, waiting.id]
    await expect(queuedAmong(moderator, ids)).resolves.toEqual(ids)

    await promoteCopyrightEmailIntake(await copyrightEmailPromotionInput(moderator, approved.id))

    await expect(queuedAmong(moderator, ids)).resolves.toEqual([waiting.id])
  })

  it('removes an admitted thread reply and keeps the undecided one', async () => {
    const { moderator, decided, untouched } = await createPendingThreadReplies()
    const ids = [decided.id, untouched.id]
    await expect(queuedAmong(moderator, ids)).resolves.toEqual(ids)

    await admitCopyrightEmailCorrespondence({
      currentUser: moderator,
      intakeId: decided.id,
      kind: 'supplement',
      targetIds: [],
      structuredSubmission: { summary: 'The claimant supplied more detail.' },
      rationale: 'The reply supplements the notice.',
      recommendationId: null,
      manualFallbackReason: 'Agent output is unavailable.',
    })

    await expect(queuedAmong(moderator, ids)).resolves.toEqual([untouched.id])
  })

  it('removes a rejected thread reply and keeps the undecided one', async () => {
    const { moderator, decided, untouched } = await createPendingThreadReplies()
    const ids = [decided.id, untouched.id]
    await expect(queuedAmong(moderator, ids)).resolves.toEqual(ids)

    await rejectCopyrightEmailCorrespondence({
      currentUser: moderator,
      intakeId: decided.id,
      kind: 'supplement',
      rationale: 'The reply adds nothing to the notice.',
      recommendationId: null,
      manualFallbackReason: 'Agent output is unavailable.',
    })

    await expect(queuedAmong(moderator, ids)).resolves.toEqual([untouched.id])
  })

  it('removes an intake whose receipt is erased and keeps the live one', async () => {
    const moderator = await createTestUser({ extraRoles: ['moderator'] })
    const erased = await createRetentionParsedEmail('queue-erased')
    const live = await createRetentionParsedEmail('queue-live')
    const ids = [erased.id, live.id]
    await expect(queuedAmong(moderator, ids)).resolves.toEqual(ids)

    await commitCopyrightEmailReceiptErasureMarker(erased.id)

    await expect(queuedAmong(moderator, ids)).resolves.toEqual([live.id])
  })

  it('removes an intake when its case evidence is unlinked and keeps another case', async () => {
    const [first, second] = await Promise.all([
      createPendingThreadReplies(),
      createPendingThreadReplies(),
    ])
    const moderator = first.moderator
    const ids = [first.decided.id, second.decided.id]
    await expect(queuedAmong(moderator, ids)).resolves.toEqual(ids)

    await unlinkCaseEmailEvidence(first.root.noticeId)

    await expect(readCopyrightIntakeRetentionState(first.decided.id)).resolves.toMatchObject({
      intakeExists: true,
      hasRawObject: false,
    })
    await expect(queuedAmong(moderator, ids)).resolves.toEqual([second.decided.id])
  })

  it('removes an intake from the queue when retention deletes it', async () => {
    const moderator = await createTestUser({ extraRoles: ['moderator'] })
    const deleted = await createRetentionParsedEmail('queue-deleted')
    const live = await createRetentionParsedEmail('queue-deleted-live')
    await bucket.put(deleted.raw_storage_key)
    const ids = [deleted.id, live.id]
    await expect(queuedAmong(moderator, ids)).resolves.toEqual(ids)

    await eraseCopyrightEmailIntakeThroughRetention(deleted.id)

    await expect(readCopyrightIntakeRetentionState(deleted.id)).resolves.toMatchObject({
      intakeExists: false,
    })
    await expect(queuedAmong(moderator, ids)).resolves.toEqual([live.id])
  })
})
