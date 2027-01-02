import { streamEntityVotes } from './stream-entity-votes.mts'
import { mergeVoteStreams, streamRelationVotes } from './stream-relation-votes.mts'
import { createAsyncGeneratorFromCursor } from '@data-stores/psql'
import sql from 'sql-template-strings'

/** Streams profile rows (one row) for the given user. */
export function streamProfile(userId: string) {
  return createAsyncGeneratorFromCursor(sql`/* streamProfile */
    SELECT
      id,
      username,
      use_display_name_from,
      markdown,
      cards_visibility,
      rewards_program_statuses_visibility,
      spending_categories_visibility,
      follows_visibility,
      topic_follows_visibility,
      rss_feed_follows_visibility,
      community_memberships_visibility,
      followers_visibility,
      likes_visibility,
      shares_visibility,
      direct_messages_audience,
      default_post_broadcast,
      default_post_privacy,
      processing_restricted_at,
      should_receive_third_party_marketing,
      country,
      ui_locale,
      uuid_extract_timestamp(id) AS created_at,
      updated_at
    FROM users
    WHERE id = ${userId}
    LIMIT 1
  `)
}

export function streamVouchNotes(userId: string) {
  return createAsyncGeneratorFromCursor(sql`/* streamVouchNotes */
    SELECT id, url_id, note, created_at FROM url_vouch_notes WHERE user_id = ${userId} ORDER BY url_id
  `)
}

export function streamFollowerNotes(userId: string) {
  return createAsyncGeneratorFromCursor(sql`/* streamFollowerNotes */
    SELECT id, action, audience, post_id, rss_feed_item_id, note, created_at
    FROM follower_distributions
    WHERE sender_user_id = ${userId} AND note IS NOT NULL
    ORDER BY id
  `)
}

/** Streams all non-deleted posts for the given user. */
export function streamPosts(userId: string) {
  return createAsyncGeneratorFromCursor(sql`/* streamPosts */
    SELECT
      id,
      post_type AS type,
      title,
      NULL::TEXT AS slug,
      markdown,
      NULL::TIMESTAMPTZ AS published_at,
      uuid_extract_timestamp(id) AS created_at,
      updated_at
    FROM posts
    WHERE created_by_id = ${userId}
      AND deleted_at IS NULL
    ORDER BY id ASC
  `)
}

/** Streams all votes for the given user. */
export async function* streamVotes(userId: string) {
  for await (const { sort_id: _sortId, ...row } of mergeVoteStreams(
    streamEntityVotes(userId),
    streamRelationVotes(userId),
  )) {
    yield row
  }
}

/** Streams email address rows for the given user. */
export function streamEmails(userId: string) {
  return createAsyncGeneratorFromCursor(sql`/* streamEmails */
    SELECT
      email_address,
      is_primary,
      created_at
    FROM user_email_addresses
    WHERE user_id = ${userId}
    ORDER BY id ASC
  `)
}

/** Streams phone number rows for the given user. */
export function streamPhones(userId: string) {
  return createAsyncGeneratorFromCursor(sql`/* streamPhones */
    SELECT
      phone_number,
      is_primary,
      created_at
    FROM user_phone_numbers
    WHERE user_id = ${userId}
    ORDER BY id ASC
  `)
}

/** Streams passkey rows for the given user (metadata only, no credential bytes or public key). */
export function streamPasskeys(userId: string) {
  return createAsyncGeneratorFromCursor(sql`/* streamPasskeys */
    SELECT
      name,
      device_type,
      is_backed_up,
      uuid_extract_timestamp(id) AS created_at,
      last_used_at
    FROM user_passkeys
    WHERE user_id = ${userId}
    ORDER BY id ASC
  `)
}

export function streamMediaUploads(userId: string) {
  return createAsyncGeneratorFromCursor(sql`/* streamMediaUploads */
    SELECT id, content_type, content_length, status, created_at, transcript_segments
    FROM media_uploads WHERE user_id = ${userId} AND status <> 'deleted' ORDER BY id
  `)
}
