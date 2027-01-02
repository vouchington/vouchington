import type {
  PublicContentProvenance,
  StaffContentProvenance,
} from '@voucha/types/entities/content-provenance'
import type * as Api from './shared'
import type { PostType } from '../posts'
import type { PostsResponseBody } from './posts-topics-and-feeds'
import type { RssFeedItemsFeedResponseBody } from '../rss-feed-items'

type PageInfo = Api.PageInfo

export type List = {
  __entity_type: 'list'
  id: string
  owner_user_id: string
  name: string
  description: string | null
  visibility: 'private' | 'unlisted' | 'public'
  created_at: string
  updated_at: string
  removed_at: string | null
  /** Set for API and MCP lists only. */
  provenance?: PublicContentProvenance
  /** Set for administrators and moderators only. */
  staff_provenance?: StaffContentProvenance
}

export type ListItem = {
  __entity_type: 'list_item'
  id: string
  list_id: string
  item_type: 'rss_feed_item' | 'post'
  entity_id: string
  order_index: number
  created_at: string
  media_type: string | null
  entity_label: string | null
  is_read?: boolean
}

export interface ListResponseBody {
  list: List
}

export interface ListsSearchResponseBody {
  results: Array<{ __entity_type: 'list'; id: string }>
  page_info: PageInfo
  lists: Record<string, List>
}

export interface FollowedListsResponseBody extends ListsSearchResponseBody {
  unavailable_list_ids: string[]
}

export type CardEntities = Omit<PostsResponseBody, 'results' | 'page_info'> &
  Omit<RssFeedItemsFeedResponseBody, 'results' | 'page_info'>

export type ListItemsResponseBody = CardEntities & {
  results: Array<{ __entity_type: 'list_item'; id: string }>
  page_info: PageInfo
  list_items: Record<string, ListItem>
  posts: Record<string, Api.Post & { root_post_type?: PostType }>
}

export type ListsFeedResponseBody = ListItemsResponseBody & {
  list_items: Record<string, ListItem & { list_name: string; is_read: boolean }>
}

export interface ListsContainingResponseBody {
  list_ids: string[]
}
