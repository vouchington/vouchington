'use client'

import { clientApi } from './instance'
import { assertPathIdentifier } from '@vouchington/api-client'
import {
  assertFollowerDistributionSendBody,
  type FollowerDistributionSendBody,
} from './follower-distributions'
import type { FollowerDistributionAcceptedResponseBody } from '@/types/api-responses'

export async function deleteShare(distributionId: string): Promise<void> {
  return clientApi.delete(
    `/api/v1/shares/${encodeURIComponent(assertPathIdentifier(distributionId))}`,
  )
}

export async function sharePostWithFollowers(
  postIdOrSlug: string,
  note?: string,
): Promise<FollowerDistributionAcceptedResponseBody> {
  const safePostIdOrSlug = assertPathIdentifier(postIdOrSlug)
  return clientApi.post<FollowerDistributionAcceptedResponseBody>(
    `/api/v1/posts/${encodeURIComponent(safePostIdOrSlug)}/shares`,
    ...(note ? [{ note }] : []),
  )
}

export async function sendPostToFollowers(
  postIdOrSlug: string,
  body: FollowerDistributionSendBody,
): Promise<FollowerDistributionAcceptedResponseBody> {
  const safePostIdOrSlug = assertPathIdentifier(postIdOrSlug)
  assertFollowerDistributionSendBody(body)
  return clientApi.post<FollowerDistributionAcceptedResponseBody>(
    `/api/v1/posts/${encodeURIComponent(safePostIdOrSlug)}/sends`,
    body,
  )
}
