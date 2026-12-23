import type { MessageKey, Translator } from '@ts-shared/ui-messages'
import type { CommunityAutomodAction } from '@/types/api-responses'

/** A held or approved post takes a label only: the label never changes its state. */
export type PendingAutomodReviewAction =
  | 'reinstate'
  | 'keep_removed'
  | 'wrong_hold'
  | 'correct_hold'
  | 'wrong_approval'
  | 'correct_approval'

export const AUTOMOD_REVIEW_REASON_CODES: Array<{ value: string; label: MessageKey }> = [
  { value: 'correct', label: 'shared.automodReview.correct' },
  { value: 'too_strict', label: 'shared.automodReview.tooStrict' },
  { value: 'wrong_policy', label: 'shared.automodReview.wrongPolicy' },
  { value: 'missing_context', label: 'shared.automodReview.missingContext' },
]

export function formatAutomodSource(action: CommunityAutomodAction, t: Translator): string {
  if (action.source_type === 'community_prompt' && action.moderator_slug) {
    return t('shared.automodReview.prompt', { name: formatSlug(action.moderator_slug) })
  }
  if (action.moderator_slug) return formatSlug(action.moderator_slug)
  return action.source_type === 'openai_omni'
    ? 'OpenAI Omni'
    : action.source_type === 'spam_detection'
      ? t('extracted.moderationAnalytics.moderationTransparencyPanel.spamDetection_6f4b2e95')
      : t('extracted.moderationAnalytics.moderationTransparencyPanel.agentModeration_3c1e8b62')
}

export function formatAutomodCurrentState(
  state: CommunityAutomodAction['current_state'],
  t: Translator,
): string {
  if (state === 'in_review') return t('extracted.reviewQueue.reviewQueueHelpers.inReview_c3905914')
  if (state === 'approved') {
    return t('extracted.communities.communityAutomodReviewAction.approvedByAutomod_2c7f4b91')
  }
  return state === 'unpublished'
    ? t('extracted.posts.unpublishFromCommunityMenuItem.unpublished_b6e07310')
    : t('extracted.communities.applicationReview.rejected_aea4a04a')
}

export function formatAutomodConfidence(score: number, t: Translator): string {
  return t('shared.automodReview.confidence', { percent: Math.round(score * 100) })
}

function formatSlug(slug: string): string {
  return slug
    .split('-')
    .map(part => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ')
}
