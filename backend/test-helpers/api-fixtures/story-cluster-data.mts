import { rssFeedItem } from './data.mts'

export const storyId = 'story-1'
export const storyPeerItemId = 'item-peer'
const exhaustedPageInfo = { has_next_page: false, start_cursor: null, end_cursor: null }
export const storyMemberPages = {
  [storyId]: { item_ids: [storyPeerItemId], page_info: exhaustedPageInfo },
}
export const storyPostIds = {}

export const webStoryClusterRssFeedItems = {
  [rssFeedItem.id]: rssFeedItem,
  [storyPeerItemId]: {
    ...rssFeedItem,
    id: storyPeerItemId,
    data: {
      ...rssFeedItem.data,
      title: 'Related cluster article',
    },
    url: {
      id: 'url-peer-1',
      url: 'https://example.com/related-cluster-article',
    },
  },
}
