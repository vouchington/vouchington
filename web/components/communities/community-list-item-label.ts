import type { Translator } from '@ts-shared/ui-messages'
import type { CommunityListItem, CommunityListItemType } from '@/types/api-responses'
import type { CommunityListPageData } from '@/types/api-responses/community-list-pages'

export function getCommunityListItemLabel(
  item: CommunityListItem,
  itemType: CommunityListItemType,
  data: CommunityListPageData,
  t: Translator,
): string {
  switch (itemType) {
    case 'topic': {
      return data.topics?.[item.entity_id]?.name ?? t('shared.communityList.thisItem')
    }
    case 'rss_feed': {
      return data.rss_feeds?.[item.entity_id]?.title ?? t('shared.communityList.thisItem')
    }
    case 'post': {
      return data.posts?.[item.entity_id]?.title ?? t('shared.communityList.thisItem')
    }
    case 'url_hostname': {
      return data.url_hostnames?.[item.entity_id]?.hostname ?? t('shared.communityList.thisItem')
    }
    case 'url': {
      return data.urls?.[item.entity_id]?.url ?? t('shared.communityList.thisItem')
    }
  }
}
