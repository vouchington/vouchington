import { beginTransaction, write } from '@data-stores/psql'
import assert from 'http-assert'
import sql from 'sql-template-strings'
import { addUrl } from '@services/urls/upsert'
import { invalidate } from '@services/entity-cache/invalidate'
import {
  assertImagesReadyForSurface,
  syncImageSurfacePlacement,
} from '@services/media-delivery-safety'
import { admitImagePlacements } from '@services/media-delivery-safety/placement-capacity'
import { enqueueSyncMediaDeliveryRegistryImages } from '@queues/notifications/enqueues'
import { enqueueOnImageCreated } from '@queues/entity-listeners/enqueues'
import { runSequentially } from '@modules/utils/run-sequentially'
import { getUserProfileLinksMax } from '@services/user-product-limits'
import {
  assertProfileLinkType,
  normalizeProfileLinkText,
  requireProfileLinkHandle,
  validateProfileLinkFields,
  validateProfileLinkHandle,
  validateProfileUrl,
  type CreateProfileLinkInput,
  type UpdateProfileLinkInput,
} from './profile-links-input.mts'
import type { ProfileLink } from './profile-links-types.mts'
export type { ProfileLink } from './profile-links-types.mts'

export { reorderProfileLinks } from './profile-links-reorder.mts'
export { listProfileLinks } from './profile-links-list.mts'
export { getProfileLinksCached } from './profile-links-cached.mts'
export type { ProfileLinkType } from './profile-links-input.mts'
async function resolveUrlId(
  userId: string,
  url: string | null | undefined,
): Promise<string | null> {
  if (!url || typeof url !== 'string') return null
  const result = await addUrl(userId, url)
  // addUrl stores no private or local host. Without this the link would be saved with no address.
  assert(result, 400, 'url must be a public web address')
  return result.id
}
export async function createProfileLink(
  userId: string,
  input: CreateProfileLinkInput,
): Promise<ProfileLink> {
  const { handle, name } = normalizeProfileLinkText(input)
  assertProfileLinkType(input.link_type)
  validateProfileLinkFields(input.link_type, input.url, handle)
  const maxProfileLinks = getUserProfileLinksMax()
  const urlId = await resolveUrlId(userId, input.url)
  // Atomic INSERT: compute next sort_order and enforce per-user limit in one query.
  // HAVING COUNT(*) < the configured profile-link cap prevents insert when at the limit.
  await using transaction = await beginTransaction()
  const imageIds = input.image_id ? [input.image_id] : []
  await runSequentially([
    () => assertImagesReadyForSurface(imageIds, transaction),
    () =>
      admitImagePlacements(
        transaction,
        imageIds.map(imageId => ({ imageId })),
      ),
  ])
  const { rows } = await transaction(sql`/* createProfileLink */
    INSERT INTO user_profile_links (user_id, link_type, sort_order, url_id, handle, name, image_id)
    SELECT
      ${userId}::uuid,
      ${input.link_type}::user_profile_link_types,
      COALESCE(MAX(sort_order), -1) + 1,
      ${urlId},
      ${handle ?? null},
      ${name ?? null},
      NULL
    FROM user_profile_links
    WHERE user_id = ${userId}
    HAVING COUNT(*) < ${maxProfileLinks}
    RETURNING id, user_id, link_type, sort_order, url_id, handle, name, image_id, created_at, updated_at
  `)
  assert(rows.length > 0, 400, `Maximum of ${maxProfileLinks} profile links allowed`)
  let row = rows[0] as Omit<ProfileLink, 'url' | 'image_placement'>
  await syncImageSurfacePlacement(
    { surfaceKind: 'user-profile-link-image', userProfileLinkId: row.id },
    input.image_id ?? null,
    input.image_id ? userId : null,
    transaction,
    { ready: true },
  )
  if (input.image_id) {
    const { rows: updated } = await transaction<Omit<ProfileLink, 'url' | 'image_placement'>>(
      sql`/* createProfileLink:setImage */
        UPDATE user_profile_links SET image_id = ${input.image_id}
        WHERE id = ${row.id}
        RETURNING id, user_id, link_type, sort_order, url_id, handle, name, image_id,
          created_at, updated_at
      `,
    )
    row = updated[0]!
  }
  await transaction.commit()
  await invalidate.profile_links(userId)
  if (row.image_id) {
    void enqueueSyncMediaDeliveryRegistryImages([row.image_id])
    void enqueueOnImageCreated(row.image_id)
  }
  // Registry projection is asynchronous. Do not advertise a placement route until listProfileLinks
  // can prove its allow record completed.
  return { ...row, url: input.url ?? null, image_placement: null }
}
export async function updateProfileLink(
  userId: string,
  linkId: string,
  input: UpdateProfileLinkInput,
): Promise<ProfileLink> {
  const { handle, name } = normalizeProfileLinkText(input)
  if (typeof input.url === 'string' && input.url.length > 0) {
    validateProfileUrl(input.url)
  }
  if (handle) {
    validateProfileLinkHandle(handle)
  }
  const urlId = input.url !== undefined ? await resolveUrlId(userId, input.url) : undefined
  // CASE WHEN preserves existing column values for fields not included in input
  await using transaction = await beginTransaction()
  let priorImageId: string | null | undefined
  if (input.image_id !== undefined) {
    // lock-reason: prevents: updating placement authority for a link concurrently removed or attached to another image; writer: profile-link image update and deletion.
    const { rows } = await transaction<{ id: string; image_id: string | null }>(sql`
      /* updateProfileLink:lockImageSurface */
      SELECT id, image_id FROM user_profile_links
      WHERE id = ${linkId} AND user_id = ${userId}
      FOR UPDATE
    `)
    assert(rows.length === 1, 404, 'Profile link not found')
    priorImageId = rows[0]!.image_id
    await syncImageSurfacePlacement(
      { surfaceKind: 'user-profile-link-image', userProfileLinkId: linkId },
      input.image_id,
      input.image_id ? userId : null,
      transaction,
    )
  }
  const { rows } = await transaction(sql`/* updateProfileLink */
    UPDATE user_profile_links
    SET
      url_id = CASE WHEN ${urlId !== undefined} THEN ${urlId ?? null} ELSE url_id END,
      handle = CASE WHEN ${handle !== undefined} THEN ${handle ?? null} ELSE handle END,
      name = CASE WHEN ${name !== undefined} THEN ${name ?? null} ELSE name END,
      image_id = CASE WHEN ${input.image_id !== undefined} THEN ${input.image_id ?? null} ELSE image_id END
    WHERE id = ${linkId} AND user_id = ${userId}
    RETURNING id, user_id, link_type, sort_order, url_id, handle, name, image_id, created_at, updated_at
  `)
  assert(rows.length > 0, 404, 'Profile link not found')
  const row = rows[0] as Omit<ProfileLink, 'url' | 'image_placement'>
  const clearsUrl = input.url !== undefined && !input.url
  assert(!clearsUrl || row.link_type !== 'url', 400, 'url is required for link_type url')
  if (row.link_type !== 'url') requireProfileLinkHandle(row.handle)
  await transaction.commit()
  await invalidate.profile_links(userId)
  if (input.image_id !== undefined) {
    void enqueueSyncMediaDeliveryRegistryImages(
      [priorImageId, row.image_id].filter((id): id is string => Boolean(id)),
    )
    if (row.image_id && row.image_id !== priorImageId) void enqueueOnImageCreated(row.image_id)
  }
  // For partial updates without url field, fetch the existing url from the primary: a lagging
  // replica may not have a url that was only just added.
  if (input.url === undefined) {
    const { rows: urlRows } = await write<{ url: string }>(sql`/* updateProfileLink:existingUrl */
      SELECT u.url
      FROM urls u
      WHERE u.id = ${row.url_id}
    `)
    const existingUrl = urlRows[0]?.url ?? null
    return { ...row, url: existingUrl, image_placement: null }
  }
  return { ...row, url: input.url ?? null, image_placement: null }
}
export async function deleteProfileLink(userId: string, linkId: string): Promise<void> {
  await using transaction = await beginTransaction()
  // lock-reason: prevents: a concurrent image update recreating placement authority during link removal; writer: profile-link image update.
  const { rows } = await transaction<{ id: string; image_id: string | null }>(
    sql`/* deleteProfileLink:lock */ SELECT id, image_id FROM user_profile_links
      WHERE id = ${linkId} AND user_id = ${userId} FOR UPDATE`,
  )
  assert(rows.length === 1, 404, 'Profile link not found')
  const priorImageId = rows[0]!.image_id
  await runSequentially([
    () =>
      syncImageSurfacePlacement(
        { surfaceKind: 'user-profile-link-image', userProfileLinkId: linkId },
        null,
        null,
        transaction,
      ),
    () =>
      transaction(sql`/* deleteProfileLink */ DELETE FROM user_profile_links WHERE id = ${linkId}`),
  ])
  await transaction.commit()
  await invalidate.profile_links(userId)
  if (priorImageId) void enqueueSyncMediaDeliveryRegistryImages([priorImageId])
}
