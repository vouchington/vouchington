import { cache } from 'react'
import { serverApi } from './instance'
import { UNKNOWN_IDENTIFIER } from './unknown-identifier'
import { returnNullForMissingEntity } from '@vouchington/api-client'
import type { PublicLandingPageResponseBody } from '@/types/api-responses'
import type { PublicLandingPage } from '@/types/landing-pages'

export const getUserLandingPage = cache(
  async (username: string, slug?: string): Promise<PublicLandingPage | null> => {
    const path = slug
      ? `/api/v1/users/${encodeURIComponent(username)}/landing-pages/${encodeURIComponent(slug)}`
      : `/api/v1/users/${encodeURIComponent(username)}/landing-page`

    return returnNullForMissingEntity(
      serverApi.get<PublicLandingPageResponseBody>(path),
      UNKNOWN_IDENTIFIER,
    )
  },
)
