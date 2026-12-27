import type { MessageKey, Translator } from '@ts-shared/ui-messages'

/**
 * Labels for the case-facing timeline events every viewer may receive. The API withholds all
 * other event types from members and case participants, so only staff can receive one of those;
 * they keep the plain event name.
 */
const caseFacingEventLabels = {
  notice_received: 'shared.copyrightTimeline.noticeReceived',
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

const restrictionStatusLabels = {
  active: 'shared.copyrightRestrictionStatus.active',
  lifted: 'shared.copyrightRestrictionStatus.lifted',
  pending: 'shared.copyrightRestrictionStatus.pending',
} as const satisfies Record<'active' | 'lifted' | 'pending', MessageKey>

export function copyrightRestrictionStatusLabel(
  status: 'active' | 'lifted' | 'pending',
  t: Translator,
): string {
  return t(restrictionStatusLabels[status])
}

export function copyrightTimelineEventLabel(eventType: string, t: Translator): string {
  if (isCaseFacingEventType(eventType)) return t(caseFacingEventLabels[eventType])
  const label = eventType.replaceAll('_', ' ')
  return label ? `${label[0]!.toUpperCase()}${label.slice(1)}` : label
}
