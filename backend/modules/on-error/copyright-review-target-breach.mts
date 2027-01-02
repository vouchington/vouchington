import Sentry from './sentry.mts'
import { logger } from '@ts-shared/utils/logger'
import { shouldLogToConsole } from './should-log-to-console.mts'
import { consoleContext } from './console-format.mts'

type CopyrightReviewTargetBreachBucket = {
  count: number
  noticeIds: readonly string[]
}

export type CopyrightReviewTargetBreachContext = {
  // null while the operator has not set `copyright.reviewTargetMinutes`.
  reviewTargetMinutes: number | null
  waitingPastTarget: CopyrightReviewTargetBreachBucket
  missedEscalation: CopyrightReviewTargetBreachBucket
  missedRestorationDeadline: CopyrightReviewTargetBreachBucket
  emailIntakesWaitingPastTarget: { count: number; emailIntakeIds: readonly string[] }
}

/**
 * Sends one tagged Sentry warning when copyright cases or received emails wait for a moderator past
 * the review target, or an open counter-notice deadline passed `escalation_at` or
 * `restoration_deadline_at`. Nothing is sent when every count is zero. The event carries counts and
 * notice or email intake ids only, copied field by field so no claimant, poster, sender, subject, or
 * body data can ride along. The five-minute sweep already bounds the rate, so there is no
 * in-process throttle. Returns whether a warning was sent.
 */
export function recordCopyrightReviewTargetBreach(
  context: CopyrightReviewTargetBreachContext,
): boolean {
  const { waitingPastTarget, missedEscalation, missedRestorationDeadline } = context
  const emails = context.emailIntakesWaitingPastTarget
  const total =
    waitingPastTarget.count +
    missedEscalation.count +
    missedRestorationDeadline.count +
    emails.count
  if (total === 0) return false
  const extra = {
    reviewTargetMinutes: context.reviewTargetMinutes,
    waitingPastTargetCount: waitingPastTarget.count,
    waitingPastTargetNoticeIds: [...waitingPastTarget.noticeIds],
    missedEscalationCount: missedEscalation.count,
    missedEscalationNoticeIds: [...missedEscalation.noticeIds],
    missedRestorationDeadlineCount: missedRestorationDeadline.count,
    missedRestorationDeadlineNoticeIds: [...missedRestorationDeadline.noticeIds],
    emailIntakesWaitingPastTargetCount: emails.count,
    emailIntakesWaitingPastTargetIds: [...emails.emailIntakeIds],
  }
  if (shouldLogToConsole()) {
    logger.warn('Copyright review target breached', {
      event: 'copyright_review_target_breach',
      ...consoleContext(extra),
    })
  }
  Sentry.captureMessage('copyright_review_target_breach', {
    level: 'warning',
    tags: {
      reason: 'copyright_review_target_breach',
      waiting_past_target: String(waitingPastTarget.count > 0),
      missed_escalation: String(missedEscalation.count > 0),
      missed_restoration_deadline: String(missedRestorationDeadline.count > 0),
      email_intakes_waiting_past_target: String(emails.count > 0),
    },
    extra,
  })
  return true
}
