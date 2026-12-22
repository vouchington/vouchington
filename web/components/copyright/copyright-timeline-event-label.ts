import type { MessageKey, Translator } from '@ts-shared/ui-messages'

/**
 * Labels for the case-facing timeline events every viewer may receive. The API withholds all
 * other event types from members and case participants, so only staff can receive one of those;
 * they keep the plain event name.
 */
const caseFacingEventLabels = {
  notice_received: 'extracted.actions.noticeReceived_06fd1990',
  provisional_restriction_imposed: 'shared.copyrightTimeline.restricted',
  placement_withheld: 'shared.copyrightTimeline.withheld',
  placement_restored: 'shared.copyrightTimeline.restored',
  appeal_received: 'shared.copyrightTimeline.appealReceived',
  appeal_reviewed: 'shared.copyrightTimeline.appealReviewed',
  counter_notice_received: 'shared.copyrightTimeline.counterNoticeReceived',
  counter_notice_reviewed: 'shared.copyrightTimeline.counterNoticeReviewed',
  withdrawal_received: 'shared.copyrightTimeline.withdrawalReceived',
} as const satisfies Record<string, MessageKey>

type CaseFacingEventType = keyof typeof caseFacingEventLabels

function isCaseFacingEventType(eventType: string): eventType is CaseFacingEventType {
  return Object.hasOwn(caseFacingEventLabels, eventType)
}

export function copyrightTimelineEventLabel(eventType: string, t: Translator): string {
  return isCaseFacingEventType(eventType)
    ? t(caseFacingEventLabels[eventType])
    : eventType.replaceAll('_', ' ')
}
