import { cache } from 'react'
import { serverApi } from './instance'
import type {
  CommunityAutomodActionsResponseBody,
  CommunityClassifierSlotResponseBody,
} from '@/types/api-responses'

interface GetOptions {
  searchParams?: Record<string, string | number | boolean | undefined>
  headers?: Record<string, string>
}

export const getCommunityAutomodRecentActions = cache(
  async (
    idOrSlug: string,
    options: GetOptions = {},
  ): Promise<CommunityAutomodActionsResponseBody> => {
    return serverApi.get<CommunityAutomodActionsResponseBody>(
      `/api/v1/communities/${idOrSlug}/automod/recent-actions`,
      options,
    )
  },
)

export const getCommunityClassifierSlot = cache(
  async (idOrSlug: string): Promise<CommunityClassifierSlotResponseBody> =>
    serverApi.get<CommunityClassifierSlotResponseBody>(
      `/api/v1/communities/${encodeURIComponent(idOrSlug)}/classifier-slot`,
    ),
)
