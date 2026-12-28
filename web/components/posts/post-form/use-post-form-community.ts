import { useState } from 'react'
import { communityPendingPostsHref } from '@/lib/links/entity-href'
import { getAudienceDefaults } from './initial-state'
import { useAudienceField } from './use-audience-field'
import type { PostFormProps } from './types'

const emptyCommunityOptions: NonNullable<PostFormProps['communityOptions']> = []

export function usePostFormCommunity({
  post,
  communityId,
  communitySlug,
  communityVisibility,
  communityPendingRedirectPath,
  initialCommunitySlug,
  communityOptions = emptyCommunityOptions,
}: Pick<
  PostFormProps,
  | 'post'
  | 'communityId'
  | 'communitySlug'
  | 'communityVisibility'
  | 'communityPendingRedirectPath'
  | 'initialCommunitySlug'
  | 'communityOptions'
>) {
  const [selectedCommunitySlug, setSelectedCommunitySlug] = useState(
    communitySlug ?? initialCommunitySlug ?? '',
  )
  const selectedCommunity = communityOptions.find(
    community => community.slug === selectedCommunitySlug,
  )
  const effectiveCommunitySlug = communitySlug ?? selectedCommunity?.slug
  const effectiveCommunityId = communityId ?? selectedCommunity?.id
  const effectiveCommunityVisibility = communityVisibility ?? selectedCommunity?.visibility
  const effectivePendingRedirectPath =
    communityPendingRedirectPath ??
    (selectedCommunity?.post_approval_required_at
      ? communityPendingPostsHref(selectedCommunity)
      : undefined)
  const audience = getAudienceDefaults({
    post,
    communitySlug: effectiveCommunitySlug,
    communityVisibility: effectiveCommunityVisibility,
  })
  const [broadcast, setBroadcast, broadcastEdited] = useAudienceField(
    audience.initialBroadcast,
    post?.broadcast,
  )
  const [privacy, setPrivacy, privacyEdited] = useAudienceField(
    audience.initialPrivacy,
    post?.privacy,
  )
  const handleSelectedCommunityChange = (nextSlug: string) => {
    setSelectedCommunitySlug(nextSlug)
    const nextCommunity = communityOptions.find(community => community.slug === nextSlug)
    const nextAudience = getAudienceDefaults({
      communitySlug: nextCommunity?.slug,
      communityVisibility: nextCommunity?.visibility,
    })
    setBroadcast(nextAudience.initialBroadcast)
    setPrivacy(nextAudience.initialPrivacy)
  }
  return {
    audience,
    audienceEdited: broadcastEdited || privacyEdited,
    broadcast,
    communityOptions,
    communitySlug,
    effectiveCommunityId,
    effectiveCommunitySlug,
    effectivePendingRedirectPath,
    handleSelectedCommunityChange,
    privacy,
    selectedCommunitySlug,
    setBroadcast,
    setPrivacy,
  }
}
