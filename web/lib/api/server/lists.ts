import { cache } from 'react'
import { serverApi } from './instance'
import { UNKNOWN_IDENTIFIER } from './unknown-identifier'
import { returnNullForMissingEntity } from '@vouchington/api-client'
import type {
  ListResponseBody,
  FollowedListsResponseBody,
  ListsSearchResponseBody,
  ListItemsResponseBody,
  ListsFeedResponseBody,
} from '@/types/api-responses'

interface GetOptions {
  searchParams?: Record<string, string | number | boolean | undefined>
  headers?: Record<string, string>
}

// The first items page carries the list header, so metadata and the page share one request.
// Primitive arguments let React's cache match the two calls.
export const getList = cache(
  async (listId: string, limit: number, mediaType?: string, unread?: boolean) =>
    returnNullForMissingEntity(
      serverApi.get<ListResponseBody & ListItemsResponseBody>(`/api/v1/lists/${listId}/items`, {
        searchParams: { media_type: mediaType, read: unread ? false : undefined, limit },
      }),
      UNKNOWN_IDENTIFIER,
    ),
)

export const getFollowedFeed = cache(async (after: string | undefined, limit: number) =>
  serverApi.get<ListsFeedResponseBody>('/api/v1/lists/feed', {
    searchParams: { after, limit },
  }),
)

export const getMyLists = cache(
  async (options: GetOptions = {}): Promise<ListsSearchResponseBody> => {
    return serverApi.get<ListsSearchResponseBody>('/api/v1/lists', options)
  },
)

export const getFollowedLists = cache(
  async (options: GetOptions = {}): Promise<FollowedListsResponseBody> =>
    serverApi.get<FollowedListsResponseBody>('/api/v1/lists/following', options),
)
