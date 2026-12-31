import { registerPostCommitAction } from '@data-stores/psql'
import type { TransactionQuery } from '@data-stores/psql/types'
import { invalidate } from '@services/entity-cache/invalidate'
import {
  syncImageSurfacePlacement,
  type ImageSurfaceReference,
} from '@services/media-delivery-safety'
import { recordPostPublicationChange } from '@services/post-publication'
import type { CommunityWithOwner } from './get.mts'
import { mapCommunityWithOwner, type CommunityRowWithOwner } from './get-mapping.mts'
import type { UpdateCommunityInput } from './update-types.mts'
import type { CommunityVisibility } from './types.mts'

export async function updateCommunityInTransaction(input: {
  communityId: string
  actorUserId: string
  update: UpdateCommunityInput
  statement: { text: string; values: unknown[] }
  query: TransactionQuery
}): Promise<{
  prior: {
    visibility: CommunityVisibility
    slug: string
    profileImageId: string | null
    bannerImageId: string | null
  } | null
  updated: CommunityWithOwner | null
}> {
  const surfaces = changedCommunitySurfaces(input.communityId, input.update)
  for (const surface of surfaces) {
    // oxlint-disable-next-line no-await-in-loop -- each surface admits, then writes its own placement.
    await syncImageSurfacePlacement(
      surface,
      surface.nextImageId ?? null,
      surface.nextImageId ? input.actorUserId : null,
      input.query,
    )
  }
  const {
    rows: [row],
  } = await input.query<
    CommunityRowWithOwner & {
      prior_visibility: CommunityVisibility
      prior_slug: string
      prior_profile_image_id: string | null
      prior_banner_image_id: string | null
    }
  >(input.statement.text, input.statement.values)
  if (!row) return { prior: null, updated: null }

  const {
    prior_visibility: visibility,
    prior_slug: slug,
    prior_profile_image_id: profileImageId,
    prior_banner_image_id: bannerImageId,
    ...updatedRow
  } = row
  const prior = { visibility, slug, profileImageId, bannerImageId }
  const updated = mapCommunityWithOwner(updatedRow)
  // Evict the id, the slug this update replaced and the new slug once the write is durable.
  registerPostCommitAction(input.query, () =>
    invalidate.communities(updated.id, prior.slug, updated.slug),
  )
  if (prior.visibility !== updated.visibility || prior.slug !== updated.slug) {
    await recordPostPublicationChange(input.query, {
      scope: { type: 'community', communityId: input.communityId },
      reason: 'community_visibility_changed',
      impactedCommunityIds: [input.communityId],
      footprint: { priorCommunityId: input.communityId, priorCommunitySlug: prior.slug },
    })
  }
  return { prior, updated }
}

function changedCommunitySurfaces(
  communityId: string,
  update: UpdateCommunityInput,
): (ImageSurfaceReference & { nextImageId?: string | null })[] {
  const references: (ImageSurfaceReference & { nextImageId?: string | null })[] = []
  if ('profile_image_id' in update) {
    references.push({
      surfaceKind: 'community-profile-image',
      communityId,
      nextImageId: update.profile_image_id ?? null,
    })
  }
  if ('banner_image_id' in update) {
    references.push({
      surfaceKind: 'community-banner-image',
      communityId,
      nextImageId: update.banner_image_id ?? null,
    })
  }
  return references
}
