import { setTestReportAbusePenaltyReviewDueAt } from '../entities/report-integrity.mts'
import { insertTestPost } from '@voucha/test-helpers'
import { setTestPostClearanceStatus } from '../entities/post-clearance.mts'
import type { PrivateUser } from '../../services/users/types.mts'
import { createParsedCopyrightEmailIntake } from '@voucha/test-helpers/copyright-email-intake-fixtures'
import { readCopyrightStaffQueueCursorBefore } from '@voucha/test-helpers/data-stores/psql/copyright-notice-reads'
import { createSignedInCopyrightForm } from '@voucha/test-helpers/services/copyright-notices/screened-form'
import { createAcceptedCopyrightNotice } from '@voucha/test-helpers/services/copyright-notices/accepted-notice'
import { createCopyrightFormFixture } from '@voucha/test-helpers/copyright-route-fixtures'
import { copyrightStaffEmailIntakeQueueCursorScope } from '../../services/copyright-notices/read-models-staff-email-intakes.mts'
import {
  decodeUuidCursor,
  encodeScopedPreciseTimestampCursor,
  isSimpleCursor,
} from '@modules/pagination'
import {
  encodeUuidCursorBefore,
  encodeDescendingCursorBefore,
} from '@voucha/test-helpers/modules/pagination/uuid-cursors'
import {
  ownedEmailQueueKeysetPolicy,
  sharedDbScopeGuard,
} from '../../../test-helpers/vitest-shared-db-scope-guard.mts'

const emailFixtures = new Map<string, { id: string; timestamp: string; afterId: string }>()

export function registerEmailQueueBudget(path: string, actorId: string) {
  const fixture = emailFixtures.get(path)
  if (!fixture) return
  return ownedEmailQueueKeysetPolicy.register(
    sharedDbScopeGuard.currentTestIdentity(),
    { actorId, ...fixture },
    sharedDbScopeGuard.recordViolation,
  )
}

export async function queuePaths(user: PrivateUser): Promise<Record<string, string>> {
  const postId = await insertTestPost({
    title: 'Review requested',
    slug: `review-queue-${user.id}`,
    createdById: user.id,
    markdown: 'Awaiting review.',
  })
  await setTestPostClearanceStatus(postId, 'in_review')
  const postsAfter = encodeDescendingCursorBefore(postId)
  const pending = await createSignedInCopyrightForm(1, { claimant: user })
  const noticeId = pending.intake.copyright_notice_id
  const cursor = await readCopyrightStaffQueueCursorBefore([noticeId])
  const acceptedId = await createAcceptedCopyrightNotice(await createCopyrightFormFixture())
  const receivedAt = new Date()
  const intake = await createParsedCopyrightEmailIntake(receivedAt)
  const timestamp = receivedAt.toISOString().replace(/Z$/, '000Z')
  const { id: afterId } = decodeUuidCursor(
    encodeUuidCursorBefore(intake.id),
    isSimpleCursor,
    'Invalid intake UUID predecessor',
  )
  const after = encodeScopedPreciseTimestampCursor(
    timestamp,
    afterId,
    copyrightStaffEmailIntakeQueueCursorScope,
  )
  const emailPath = `/api/v1/copyright-email-intakes/review-queue?limit=1&after=${encodeURIComponent(after)}`
  emailFixtures.set(emailPath, { id: intake.id, timestamp, afterId })
  return {
    '/api/v1/posts/review-queue': `/api/v1/posts/review-queue?limit=1&after=${encodeURIComponent(postsAfter)}`,
    '/api/v1/copyright-email-intakes/review-queue': emailPath,
    '/api/v1/copyright-notices/review-queue': `/api/v1/copyright-notices/review-queue?limit=1&after=${encodeURIComponent(cursor)}`,
    '/api/v1/copyright-notices/:id': `/api/v1/copyright-notices/${acceptedId}`,
  }
}

export async function penaltyReviewPath(penalty: string) {
  const dueAt = new Date(Date.now() - 60000)
  await setTestReportAbusePenaltyReviewDueAt(penalty, dueAt)
  const before = decodeUuidCursor(
    encodeUuidCursorBefore(penalty),
    isSimpleCursor,
    'Invalid penalty predecessor',
  )
  const penaltyAfter = encodeScopedPreciseTimestampCursor(
    dueAt.toISOString().replace(/Z$/, '000Z'),
    before.id,
    'report-integrity:penalty-reviews:due:asc',
  )

  return `/api/v1/report-integrity/penalties/review-due?limit=1&after=${encodeURIComponent(penaltyAfter)}`
}
