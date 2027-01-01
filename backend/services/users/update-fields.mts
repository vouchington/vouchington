import { isUniqueViolation } from '@vouchington/postgres'
import {
  enqueueFarewellBestEffort,
  enqueueReturnBestEffort,
} from '@queues/activitypub/enqueues/publishing'
import { enqueueOnUserUpdatedBestEffort } from '@queues/entity-listeners/enqueues'
import { getRequestCurrentUser, setRequestCurrentUser } from '@modules/utils/request-context'
import { getPrivateUserByAny } from './get.mts'
import assert from 'http-assert'
import { validateUsername } from '@modules/utils'
import { normalizeKey } from '@ts-shared/utils/strings'
import type { PrivateUser, UpdateUserOptions } from './types.mts'
import { oauthProviders } from '@services/oauth-accounts'
import { addEntityBloomKeys } from '@services/entity-cache/bloom-filter-repair'
import { invalidate } from '@services/entity-cache/invalidate'
import sql from 'sql-template-strings'
import { appendSet, appendVisibilityFields } from './update-fields-visibility.mts'
import { appendCountryField, appendUiLocaleField } from './update-fields-locale.mts'
import { appendUserPreferenceFields, hasUserFieldUpdates } from './update-fields-preferences.mts'
import { assertUsernameNotReserved } from './reserved-usernames.mts'
import { commitUserUpdateOperation } from './update-username-publication.mts'

const userMetricsVisibilityFields = [
  'community_memberships_visibility',
  'followers_visibility',
  'follows_visibility',
  'rss_feed_follows_visibility',
  'shares_visibility',
  'topic_follows_visibility',
] as const satisfies ReadonlyArray<keyof UpdateUserOptions>

export async function updateUserFields(
  userId: string,
  options: UpdateUserOptions & { expectedModerationDays?: number[] },
  loadedUser?: Pick<PrivateUser, 'username'>,
): Promise<PrivateUser | undefined> {
  const invalidatesUserMetrics = hasUserMetricsVisibilityUpdate(options)
  const {
    username,
    use_display_name_from,
    cards_visibility,
    rewards_program_statuses_visibility,
    spending_categories_visibility,
    follows_visibility,
    topic_follows_visibility,
    rss_feed_follows_visibility,
    community_memberships_visibility,
    followers_visibility,
    likes_visibility,
    default_post_broadcast,
    default_post_privacy,
    is_engagement_emails_enabled,
    news_digest_frequency,
    is_moderation_emails_enabled,
    community_digest_frequency,
    moderation_email_cadence,
    moderation_email_days_of_week,
    moderation_email_time_of_day,
    moderation_email_timezone,
    processing_restricted_at,
    should_receive_third_party_marketing,
    country,
    ui_locale,
    direct_messages_audience,
    is_fediverse_federation_enabled,
  } = options
  let validatedUsername: string | undefined

  if (!hasUserFieldUpdates(options)) return undefined

  if (typeof username === 'string' && username !== '') {
    const existingUser = loadedUser ?? (await getPrivateUserByAny(userId))
    assert(existingUser, 404, 'User not found')
    assertUsernameNotReserved(username)
  }

  const query = sql`UPDATE users SET`
  let hasSet = false

  // Only validate and set if provided and not empty (empty strings are ignored)
  if (use_display_name_from !== undefined && use_display_name_from !== '') {
    assert(typeof use_display_name_from === 'string', 422, 'use_display_name_from invalid')
    const validDisplayNameSources = ['username', ...oauthProviders]
    assert(
      validDisplayNameSources.includes(use_display_name_from),
      422,
      `use_display_name_from must be one of: ${validDisplayNameSources.join(', ')}`,
    )
    if (use_display_name_from === 'username' && username === undefined) {
      const user = loadedUser ?? (await getPrivateUserByAny(userId))
      assert(user?.username, 422, 'Cannot use username as display name source without a username')
    }
    hasSet = appendSet(query, hasSet, sql`use_display_name_from = ${use_display_name_from}`)
  }

  if (typeof username === 'string') {
    validatedUsername = validateUsername(username)
    hasSet = appendSet(query, hasSet, sql`username = ${validatedUsername}`)
  }

  hasSet = appendVisibilityFields(query, hasSet, {
    cards_visibility,
    community_memberships_visibility,
    direct_messages_audience,
    followers_visibility,
    follows_visibility,
    likes_visibility,
    shares_visibility: options.shares_visibility,
    rewards_program_statuses_visibility,
    rss_feed_follows_visibility,
    spending_categories_visibility,
    topic_follows_visibility,
  })

  hasSet = appendUserPreferenceFields(query, hasSet, {
    default_post_broadcast,
    default_post_privacy,
    is_engagement_emails_enabled,
    news_digest_frequency,
    is_moderation_emails_enabled,
    community_digest_frequency,
    moderation_email_cadence,
    moderation_email_days_of_week,
    moderation_email_time_of_day,
    moderation_email_timezone,
    processing_restricted_at,
    should_receive_third_party_marketing,
    is_fediverse_federation_enabled,
  })

  hasSet = appendCountryField(query, hasSet, country)

  hasSet = appendUiLocaleField(query, hasSet, ui_locale)

  if (!hasSet) return undefined

  // view_users_private scans users, so it cannot see this UPDATE in the same statement.
  // RETURNING supplies the replaced username; the private row is the next statement.
  query.append(sql` WHERE id = ${userId} AND deleted_at IS NULL`)
  const expected = options.expectedModerationDays
  if (expected) query.append(sql` AND moderation_email_days_of_week = ${expected}::smallint[]`)
  query.append(sql`
    RETURNING WITH (OLD AS prior) prior.username AS previous_username,
      prior.is_fediverse_federation_enabled AS was_federation_enabled, id
  `)
  // An authenticated row can predate another rename; invalidate the version this UPDATE replaced.
  const replaced = await commitUsernameAwareUpdate(userId, query, validatedUsername)
  if (expected) assert(replaced, 409, 'Moderation email days changed elsewhere')
  const previousUsername =
    typeof validatedUsername === 'string' ? replaced?.previous_username : undefined
  const updatedUser = await getPrivateUserByAny(userId, { readOnly: false })
  assert(updatedUser, 404, 'User not found')
  if ((getRequestCurrentUser() as PrivateUser | null | undefined)?.id === updatedUser.id)
    setRequestCurrentUser(updatedUser)

  const bloomUpdate =
    typeof username === 'string' ? addEntityBloomKeys('users', [normalizeKey(username)]) : undefined
  const invalidateUser = invalidatesUserMetrics ? invalidate.usersWithMetrics : invalidate.users
  await invalidateUser(userId, previousUsername, validatedUsername)

  await Promise.all([
    bloomUpdate,
    enqueueOnUserUpdatedBestEffort(userId),
    enqueueFederationChange(
      userId,
      replaced?.was_federation_enabled,
      is_fediverse_federation_enabled,
    ),
  ])
  return updatedUser
}

async function enqueueFederationChange(
  userId: string,
  wasEnabled: boolean | undefined,
  isEnabled: boolean | undefined,
) {
  if (wasEnabled === isEnabled) return
  if (isEnabled === true) await enqueueReturnBestEffort(userId)
  if (isEnabled === false) await enqueueFarewellBestEffort(userId)
}

async function commitUsernameAwareUpdate(
  userId: string,
  statement: ReturnType<typeof sql>,
  validatedUsername: string | undefined,
) {
  try {
    return await commitUserUpdateOperation(userId, 'fields', statement, validatedUsername)
  } catch (err) {
    if (isUniqueViolation(err, 'idx_users__username')) {
      assert(false, 422, 'Username is already taken')
    }
    throw err
  }
}

function hasUserMetricsVisibilityUpdate(options: UpdateUserOptions): boolean {
  return userMetricsVisibilityFields.some(field => options[field] !== undefined)
}
