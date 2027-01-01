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

export const getList = cache(
  async (
    listId: string,
    options?: { headers?: Record<string, string> },
  ): Promise<ListResponseBody | null> => {
    return returnNullForMissingEntity(
      serverApi.get<ListResponseBody>(`/api/v1/lists/${listId}`, options),
      UNKNOWN_IDENTIFIER,
    )
  },
)

export const getListItems = cache(
  async (listId: string, options: GetOptions = {}): Promise<ListItemsResponseBody> => {
    return serverApi.get<ListItemsResponseBody>(`/api/v1/lists/${listId}/items`, options)
  },
)

export const getFollowedFeed = cache(
  async (after: string | undefined, limit: number, inline: boolean) =>
    serverApi.get<ListsFeedResponseBody>('/api/v1/lists/feed', {
      searchParams: { after, limit, ...(inline && { include_content: true }) },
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
