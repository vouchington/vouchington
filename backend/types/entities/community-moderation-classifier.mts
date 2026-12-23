import type { CommunityAutomodAction } from './community.mts'

/**
 * The seeded community-moderation classifier (C8). One call asks one yes/no question per active
 * community moderation prompt of a post's community.
 */
export const COMMUNITY_MODERATION_CLASSIFIER_SLUG = 'community-moderation'

/**
 * What a community rule is asked about a post. Approve rules describe the posts to approve; every
 * other action's rule describes what a post must not do.
 */
export type CommunityRuleQuestion = 'breaks' | 'fits'

export function communityRuleQuestion(action: CommunityAutomodAction): CommunityRuleQuestion {
  return action === 'approve' ? 'fits' : 'breaks'
}

const FITS_QUESTION_TEMPLATE = `Does the content above clearly fit this community rule's description? Answer yes only when the description plainly applies to the content, not when it merely touches a related topic.\n\nCommunity rule: {{candidate}}`

/**
 * The `{{candidate}}` template that asks `question`. The classifier's prompt version owns the
 * `breaks` wording; the `fits` wording is the same for every version.
 */
export function communityRuleQuestionTemplate(
  question: CommunityRuleQuestion,
  breaksTemplate: string,
): string {
  return question === 'fits' ? FITS_QUESTION_TEMPLATE : breaksTemplate
}
