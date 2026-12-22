import type { Translator } from '@ts-shared/ui-messages'
import type { LandingPageItem } from '@/types/landing-pages'
import { LANDING_PAGE_ITEM_TYPE_LABELS } from './landing-pages-manager/item-type-labels'

/** The item's own name, or its type when it has none. */
export function landingPageItemLabel(item: LandingPageItem, t: Translator): string {
  return itemName(item) || t(LANDING_PAGE_ITEM_TYPE_LABELS[item.type])
}

function itemName(item: LandingPageItem): string | null | undefined {
  switch (item.type) {
    case 'profile_link':
      return item.profile_link.name || item.profile_link.handle || item.profile_link.url
    case 'review':
      return item.review.title
    case 'referral_link':
      return item.referral_link.label || item.referral_link.referral_program_name
    case 'link':
      return item.label
    case 'topic_group':
      return item.topic.name
  }
}
