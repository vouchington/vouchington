import type { MessageKey } from '@ts-shared/ui-messages'
import type { LandingPageAddType } from './options'

/** Names of the item types, in the order the "Add item type" menu lists them. */
export const LANDING_PAGE_ITEM_TYPE_LABELS = {
  link: 'extracted.landingPagesManager.itemPickerAddType.link_a6a32dbc',
  profile_link: 'extracted.landingPagesManager.itemPickerAddType.profileLink_bdb5518e',
  review: 'extracted.landingPagesManager.itemPickerAddType.review_aff0766a',
  referral_link: 'extracted.landingPagesManager.itemPickerAddType.referralLink_441c6d0e',
  topic_group: 'extracted.landingPagesManager.itemPickerAddType.topicGroup_dfa81373',
} as const satisfies Record<LandingPageAddType, MessageKey>
