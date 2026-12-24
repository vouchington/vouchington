import { write, read, beginTransaction } from '@data-stores/psql'
import type { BasicUser } from './types.mts'
import { isSlug } from '@modules/utils'
import sql from 'sql-template-strings'
import { addEntityBloomKeys } from '@services/entity-cache/bloom-filter-repair'
import { normalizeKey } from '@ts-shared/utils/strings'
import assert from 'http-assert'
import { getPrivateUserByAny } from './get.mts'
import {
  AUTOTAGGER_AGENT_SYSTEM_USERNAME,
  AUTOTAGGER_CLASSIFIER_SYSTEM_USERNAME,
  MODERATION_SYSTEM_USERNAME,
  RSS_FEED_AUTO_UPDATER_USERNAME,
  STORY_CLUSTERING_CLASSIFIER_SYSTEM_USERNAME,
} from './constants.mts'

type SystemUserRow = {
  id: string
  username: string
  use_display_name_from: NonNullable<BasicUser['use_display_name_from']> | null
}

const systemUsers = new Map<string, SystemUserRow>()

/**
 * System users are used by the system to perform actions.
 * There is no login associated with them.
 */

/**
 * Reserved system usernames are looked up by literal username elsewhere (role grants, agent rows).
 * Any authenticated user can rename themselves via PATCH /api/v1/my/identity, so a reserved
 * username can be squatted before this runs. Reclaim it from any non-system holder (renaming them
 * out of the way using their own full UUIDv7, so no two reclaimed squatters can collide) before
 * upserting the explicitly classified platform identity, so ownership is structural rather than trusted
 * by username string alone.
 */
export const upsertSystemUser = async (
  username: string,
  kind: 'official' | 'system' = 'system',
): Promise<SystemUserRow> => {
  assert(isSlug(username), 422, 'Username must be a valid slug')
  await using query = await beginTransaction()
  await write(
    sql`/* upsertSystemUser */
        UPDATE users
        SET username = 'reclaimed-' || replace(id::text, '-', '')
        WHERE LOWER(username) = LOWER(${username}) AND platform_account_kind IS NULL
      `,
    { query },
  )
  const { rows } = await write<SystemUserRow>(
    sql`/* upsertSystemUser */
        INSERT INTO users (username, platform_account_kind, vote_weight_override)
        VALUES (${username}, ${kind}, 1)
        ON CONFLICT ((LOWER(username))) WHERE username IS NOT NULL
        DO UPDATE SET username = EXCLUDED.username, platform_account_kind = ${kind},
          vote_weight_override = COALESCE(users.vote_weight_override, 1)
        WHERE users.platform_account_kind IS NOT NULL
        RETURNING id, username, use_display_name_from
      `,
    { query },
  )
  const result = rows[0]
  await query.commit()
  // The reserved name may have just moved here from the user who held it.
  await addEntityBloomKeys('users', [normalizeKey(username)])
  return result
}

export const getSystemUserByUsername = async (username: string): Promise<SystemUserRow | null> => {
  if (systemUsers.has(username)) return systemUsers.get(username)!
  const { rows } = await read<SystemUserRow>(sql`/* getSystemUserByUsername */
    SELECT id, username, use_display_name_from
    FROM users
    WHERE username = ${username} AND platform_account_kind = 'system'
    LIMIT 1
  `)
  const user = rows[0] || null
  if (user) {
    systemUsers.set(username, user)
  }
  return user
}

/** Load the actual persisted roles before using a system user as an authorization actor. */
export async function getSystemUserForAuthorization(username: string) {
  const systemUser = await getSystemUserByUsername(username)
  if (!systemUser) return null
  return getPrivateUserByAny(systemUser.id, { readOnly: false })
}

export async function getRssFeedAutoUpdaterUserId(): Promise<string> {
  const user = await getSystemUserByUsername(RSS_FEED_AUTO_UPDATER_USERNAME)
  if (!user) throw new Error(`System user ${RSS_FEED_AUTO_UPDATER_USERNAME} not found`)
  return user.id
}

export async function getModerationSystemUserId(): Promise<string> {
  const user = await getSystemUserByUsername(MODERATION_SYSTEM_USERNAME)
  if (!user) throw new Error(`System user ${MODERATION_SYSTEM_USERNAME} not found`)
  return user.id
}

// C6's shared actor for classifier-derived topic votes (backend/services/classifiers) -- a
// dedicated system user distinct from the reserved 'autotagger' account, which C7 acts as.
export async function getAutotaggerClassifierSystemUserId(): Promise<string> {
  const user = await getSystemUserByUsername(AUTOTAGGER_CLASSIFIER_SYSTEM_USERNAME)
  if (!user) throw new Error(`System user ${AUTOTAGGER_CLASSIFIER_SYSTEM_USERNAME} not found`)
  return user.id
}

/** The scoped reasoning autotagger's (C7) actor on its run receipts and the topic relations it adds. */
export async function getAutotaggerAgentSystemUserId(): Promise<string> {
  const user = await getSystemUserByUsername(AUTOTAGGER_AGENT_SYSTEM_USERNAME)
  if (!user) throw new Error(`System user ${AUTOTAGGER_AGENT_SYSTEM_USERNAME} not found`)
  return user.id
}

/** The shared actor recorded on the story-clustering classifier's run receipts. */
export async function getStoryClusteringClassifierSystemUserId(): Promise<string> {
  const user = await getSystemUserByUsername(STORY_CLUSTERING_CLASSIFIER_SYSTEM_USERNAME)
  if (!user) throw new Error(`System user ${STORY_CLUSTERING_CLASSIFIER_SYSTEM_USERNAME} not found`)
  return user.id
}
