import type { MessageKey, Translator } from '@ts-shared/ui-messages'

const SOURCE_KIND_KEYS: Record<string, MessageKey> = {
  signed_in_form: 'copyright.staff.sourceKind.signed_in_form',
  guest_form: 'copyright.staff.sourceKind.guest_form',
  email: 'copyright.staff.sourceKind.email',
  staff: 'copyright.staff.sourceKind.staff',
}

const SCREENING_RECOMMENDATION_KEYS: Record<string, MessageKey> = {
  not_obviously_invalid: 'copyright.staff.screeningRecommendation.not_obviously_invalid',
  invalid_or_spam: 'copyright.staff.screeningRecommendation.invalid_or_spam',
}

const SCREENING_STATE_KEYS: Record<string, MessageKey> = {
  pending: 'copyright.staff.screeningState.pending',
  failed: 'copyright.staff.screeningState.failed',
  completed: 'copyright.staff.screeningState.completed',
}

const ACTION_INTENT_KEYS: Record<string, MessageKey> = {
  withhold: 'copyright.staff.actionIntent.withhold',
  restore: 'copyright.staff.actionIntent.restore',
}

const DELIVERY_CHANNEL_KEYS: Record<string, MessageKey> = {
  in_app: 'copyright.staff.deliveryChannel.in_app',
  email: 'copyright.staff.deliveryChannel.email',
}

const DELIVERY_KIND_KEYS: Record<string, MessageKey> = {
  owner_information_notice: 'copyright.staff.deliveryKind.owner_information_notice',
  redress_decision_notice: 'copyright.staff.deliveryKind.redress_decision_notice',
  claimant_receipt: 'copyright.staff.deliveryKind.claimant_receipt',
  status_update: 'copyright.staff.deliveryKind.status_update',
  poster_restriction_notice: 'copyright.staff.deliveryKind.poster_restriction_notice',
  poster_review_notice: 'copyright.staff.deliveryKind.poster_review_notice',
  poster_restoration_notice: 'copyright.staff.deliveryKind.poster_restoration_notice',
  claimant_decision_notice: 'copyright.staff.deliveryKind.claimant_decision_notice',
  counter_notice_forwarding: 'copyright.staff.deliveryKind.counter_notice_forwarding',
  staff_information_request: 'copyright.staff.deliveryKind.staff_information_request',
  email_intake_rejected: 'copyright.staff.deliveryKind.email_intake_rejected',
  email_intake_needs_information: 'copyright.staff.deliveryKind.email_intake_needs_information',
  email_intake_received: 'copyright.staff.deliveryKind.email_intake_received',
}

const APPEAL_RECOMMENDATION_KEYS: Record<string, MessageKey> = {
  confirm: 'copyright.staff.appealRecommendation.confirm',
  modify: 'copyright.staff.appealRecommendation.modify',
  reverse: 'copyright.staff.appealRecommendation.reverse',
  uncertain: 'copyright.staff.appealRecommendation.uncertain',
}

const CORRESPONDENCE_KIND_KEYS: Record<string, MessageKey> = {
  complaint: 'copyright.staff.correspondenceKind.complaint',
  supplement: 'copyright.staff.correspondenceKind.supplement',
  appeal: 'copyright.staff.correspondenceKind.appeal',
  counter_notice: 'copyright.staff.correspondenceKind.counter_notice',
  withdrawal: 'copyright.staff.correspondenceKind.withdrawal',
  court_or_ccb_hold: 'copyright.staff.correspondenceKind.court_or_ccb_hold',
}

const TERRITORIAL_OUTCOME_KEYS: Record<string, MessageKey> = {
  restrict: 'copyright.staff.territorialOutcome.restrict',
  no_action: 'copyright.staff.territorialOutcome.no_action',
}

const TERRITORIAL_PARTY_ROLE_KEYS: Record<string, MessageKey> = {
  notifier: 'copyright.staff.territorialPartyRole.notifier',
  poster: 'copyright.staff.territorialPartyRole.poster',
  reviewer: 'copyright.staff.territorialPartyRole.reviewer',
}

const TERRITORIAL_DISPOSITION_KEYS: Record<string, MessageKey> = {
  maintain: 'copyright.staff.territorialDisposition.maintain',
  revoke: 'copyright.staff.territorialDisposition.revoke',
}

const GUIDANCE_STATUS_KEYS: Record<string, MessageKey> = {
  present: 'copyright.staff.guidanceStatus.present',
  missing: 'copyright.staff.guidanceStatus.missing',
  unclear: 'copyright.staff.guidanceStatus.unclear',
}

export function copyrightSourceKindLabel(sourceKind: string, t: Translator): string {
  return t(SOURCE_KIND_KEYS[sourceKind] ?? 'copyright.staff.sourceKind.unknown')
}

export function copyrightScreeningRecommendationLabel(
  recommendation: string | null | undefined,
  t: Translator,
): string {
  return t(
    (recommendation ? SCREENING_RECOMMENDATION_KEYS[recommendation] : undefined) ??
      'copyright.staff.recommendation.unknown',
  )
}

export function copyrightScreeningStateLabel(state: string, t: Translator): string {
  return t(SCREENING_STATE_KEYS[state] ?? 'copyright.staff.screeningState.unknown')
}

export function copyrightActionIntentLabel(action: string, t: Translator): string {
  return t(ACTION_INTENT_KEYS[action] ?? 'copyright.staff.actionIntent.unknown')
}

export function copyrightDeliveryChannelLabel(channel: string, t: Translator): string {
  return t(DELIVERY_CHANNEL_KEYS[channel] ?? 'copyright.staff.deliveryChannel.unknown')
}

export function copyrightDeliveryKindLabel(deliveryKind: string, t: Translator): string {
  return t(DELIVERY_KIND_KEYS[deliveryKind] ?? 'copyright.staff.deliveryKind.unknown')
}

export function copyrightAppealRecommendationLabel(
  recommendation: string | null | undefined,
  t: Translator,
): string {
  return t(
    (recommendation ? APPEAL_RECOMMENDATION_KEYS[recommendation] : undefined) ??
      'copyright.staff.recommendation.unknown',
  )
}

export function copyrightCorrespondenceKindLabel(kind: string, t: Translator): string {
  return t(CORRESPONDENCE_KIND_KEYS[kind] ?? 'copyright.staff.correspondenceKind.unknown')
}

export function copyrightTerritorialOutcomeLabel(outcome: string, t: Translator): string {
  return t(TERRITORIAL_OUTCOME_KEYS[outcome] ?? 'copyright.staff.territorialOutcome.unknown')
}

export function copyrightTerritorialPartyRoleLabel(role: string, t: Translator): string {
  return t(TERRITORIAL_PARTY_ROLE_KEYS[role] ?? 'copyright.staff.territorialPartyRole.unknown')
}

export function copyrightTerritorialDispositionLabel(disposition: string, t: Translator): string {
  return t(
    TERRITORIAL_DISPOSITION_KEYS[disposition] ?? 'copyright.staff.territorialDisposition.unknown',
  )
}

export function copyrightGuidanceStatusLabel(status: string, t: Translator): string {
  return t(GUIDANCE_STATUS_KEYS[status] ?? 'copyright.staff.guidanceStatus.unknown')
}
