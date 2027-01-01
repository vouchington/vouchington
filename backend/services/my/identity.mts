import { invalidate } from '@services/entity-cache/invalidate'
import { addEntityBloomKeys } from '@services/entity-cache/bloom-filter-repair'
import { normalizeKey } from '@ts-shared/utils/strings'
import { beginTransaction, read } from '@data-stores/psql'
import assert from 'http-assert'
import sql from 'sql-template-strings'
import { clearRequestCurrentUser } from '@modules/utils/request-context'
import { validateUsername } from '@modules/utils'
import onError from '@modules/on-error'
import { getPrivateUserByAny } from '@services/users'
import { assertUsernameNotReserved } from '@services/users/reserved-usernames'
import { commitUserUpdateOperation } from '@services/users/update-username-publication'
import { ensureDefaultLandingPage } from './landing-pages/index.mts'
import { enqueueOnUserUpdated } from '@queues/entity-listeners/enqueues'
import { syncImageSurfacePlacement } from '@services/media-delivery-safety'
import { enqueueSyncMediaDeliveryRegistryImages } from '@queues/notifications/enqueues'

export async function updateUsername(userId: string, username: string): Promise<void> {
  const validated = validateUsername(username)
  assertUsernameNotReserved(validated)
  const existing = await getPrivateUserByAny(validated)
  assert(!existing || existing.id === userId, 422, `Username ${username} is already taken`)
  const input = sql`UPDATE users SET username = ${validated}`
  input.append(sql` WHERE id = ${userId} AND deleted_at IS NULL`)
  input.append(sql` RETURNING WITH (OLD AS prior) prior.username AS previous_username`)
  const replaced = await commitUserUpdateOperation(userId, 'identity', input, validated)
  clearRequestCurrentUser(userId)
  // A ready filter must hold the new name before anything looks it up.
  await addEntityBloomKeys('users', [normalizeKey(validated)])
  // Cover both committed writes before the response reloads the user, even if setup fails.
  try {
    await ensureDefaultLandingPage(userId, validated, { invalidateAfterRename: true })
  } catch (err) {
    onError(err as Error)
  } finally {
    await invalidate.users(userId, replaced?.previous_username, validated)
  }
  void enqueueOnUserUpdated(userId)
}

export async function updateProfileImageId(
  userId: string,
  profileImageId: string | null,
): Promise<void> {
  if (profileImageId !== null) {
    const { rows } = await read(
      sql`/* updateProfileImageId */ SELECT id FROM images WHERE id = ${profileImageId} AND created_by_id = ${userId} AND deleted_at IS NULL AND quarantine_pending_at IS NULL LIMIT 1`,
    )
    assert(rows.length > 0, 400, 'Image not found or does not belong to you')
  }
  await using transaction = await beginTransaction()
  await syncImageSurfacePlacement(
    { surfaceKind: 'user-profile-image', userId },
    profileImageId,
    profileImageId ? userId : null,
    transaction,
  )
  const { rows, rowCount } = await transaction<{ previous_profile_image_id: string | null }>(
    sql`/* updateProfileImageId */ UPDATE users SET profile_image_id = ${profileImageId} WHERE id = ${userId} AND deleted_at IS NULL RETURNING WITH (OLD AS prior) prior.profile_image_id AS previous_profile_image_id`,
  )
  assert(rowCount === 1, 404, 'User not found')
  await transaction.commit()
  clearRequestCurrentUser(userId)
  await invalidate.users(userId)
  void enqueueSyncMediaDeliveryRegistryImages(
    [rows[0]?.previous_profile_image_id, profileImageId].filter((id): id is string => Boolean(id)),
  )
  void enqueueOnUserUpdated(userId)
}
