import type { MessageKey } from '@ts-shared/ui-messages'
import type { LandingPageAddType, LandingPageItemOptions } from './options'
import { isHttpUrlWithoutFragment } from '@/lib/url/valid-url'

export function isAddItemDisabled(
  addType: LandingPageAddType,
  selectedCandidateId: string,
  selectedTopicId: string,
  linkLabel: string,
  linkUrl: string,
  options: LandingPageItemOptions,
  selectedGroupReviewIds: string[],
  selectedGroupReferralIds: string[],
): boolean {
  if (addType === 'link') return !linkLabel.trim() || !isHttpUrlWithoutFragment(linkUrl)
  if (addType === 'topic_group')
    return (
      !selectedTopicId ||
      (selectedGroupReviewIds.length === 0 && selectedGroupReferralIds.length === 0)
    )
  if (addType === 'profile_link')
    return !selectedCandidateId || options.availableProfileLinks.length === 0
  if (addType === 'review') return !selectedCandidateId || options.availableReviews.length === 0
  return !selectedCandidateId || options.availableReferralLinks.length === 0
}

export function emptyCandidateMessage(
  addType: LandingPageAddType,
  options: LandingPageItemOptions,
  selectedTopicId: string,
): MessageKey | null {
  if (addType === 'profile_link' && options.availableProfileLinks.length === 0)
    return 'shared.landingPageEditor.noProfileLinks'
  if (addType === 'review' && options.availableReviews.length === 0)
    return 'shared.landingPageEditor.noReviews'
  if (addType === 'referral_link' && options.availableReferralLinks.length === 0)
    return 'shared.landingPageEditor.noReferralLinks'
  if (addType === 'topic_group' && options.topicOptions.length === 0)
    return 'shared.landingPageEditor.noTopics'
  if (
    addType === 'topic_group' &&
    selectedTopicId &&
    options.availableGroupReviews.length === 0 &&
    options.availableGroupReferralLinks.length === 0
  )
    return 'shared.landingPageEditor.emptyGroup'
  return null
}
