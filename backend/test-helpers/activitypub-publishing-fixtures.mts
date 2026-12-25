import { randomUUID } from 'node:crypto'
import { write } from '@data-stores/psql'
import { encryptSecret } from '@modules/token-secrets'
import sql from 'sql-template-strings'
import { getOrCreateActorKeyPair } from '../services/ap-actor-keys/index.mts'
import { createFederatedUser, createRemoteActorFixture } from './ap-inbox-activity-fixtures.mts'
import { insertTestPost } from './entities/posts.mts'

type TestPost = Parameters<typeof insertTestPost>[0]

/** A member who opted in and has a signing key. */
export async function createPublishingMember() {
  const member = await createFederatedUser()
  await getOrCreateActorKeyPair(member.id)
  return member
}

/** An approved public discussion, unless the test overrides that. */
export function insertPublishablePost(memberId: string, overrides: Partial<TestPost> = {}) {
  const suffix = randomUUID()
  return insertTestPost({
    title: `Post ${suffix}`,
    slug: `post-${suffix}`,
    markdown: 'Original text.',
    createdById: memberId,
    clearanceStatus: 'approved',
    ...overrides,
  })
}

export async function followFromRemoteServer(memberId: string) {
  const actor = await createRemoteActorFixture()
  await write(sql`/* followFromRemoteServer */
    INSERT INTO relation__remote_actor__follow__user (subject_id, object_id)
    VALUES (${actor.id}, ${memberId})
  `)
  return actor
}

/** A follower on a server with a shared inbox, who followed `minutesAgo`. */
export async function followFromSharedInbox(
  memberId: string,
  sharedInboxUrl: string,
  minutesAgo: number,
) {
  const actor = await createRemoteActorFixture()
  await write(sql`/* followFromSharedInbox:actor */
    UPDATE remote_actors SET shared_inbox_url = ${sharedInboxUrl} WHERE id = ${actor.id}
  `)
  await write(sql`/* followFromSharedInbox:follow */
    WITH cycle AS (
      INSERT INTO activitypub_remote_follow_activities
        (id, activity_id, remote_actor_identity_id, target_user_id)
      VALUES (uuidv7(make_interval(mins => ${-minutesAgo})), ${`${actor.actor_uri}/follow`}, ${actor.id}, ${memberId})
      RETURNING id
    )
    INSERT INTO relation__remote_actor__follow__user
      (subject_id, object_id, inbound_follow_activity_row_id)
    SELECT ${actor.id}, ${memberId}, cycle.id FROM cycle
  `)
  return actor
}

export async function editTestPostText(postId: string, markdown: string): Promise<void> {
  await write(sql`/* editTestPostText */
    UPDATE posts SET markdown = ${markdown} WHERE id = ${postId}
  `)
}

/** Moves a post between the review states an edit or a moderator puts it in. */
export async function setTestPostReview(
  postId: string,
  state: 'approved' | 'in_review' | 'rejected',
): Promise<void> {
  await write(sql`/* setTestPostReview */
    UPDATE posts SET
      approved_at = CASE WHEN ${state} = 'approved' THEN NOW() END,
      in_review_at = CASE WHEN ${state} = 'in_review' THEN NOW() END,
      rejected_at = CASE WHEN ${state} = 'rejected' THEN NOW() END
    WHERE id = ${postId}
  `)
}

export async function ageTestDeparture(memberId: string, days: number): Promise<void> {
  await write(sql`/* ageTestDeparture */
    UPDATE users SET fediverse_federation_changed_at = NOW() - make_interval(days => ${days})
    WHERE id = ${memberId}
  `)
}

/** A post whose fan-out stopped an hour ago without finishing. */
export async function insertStalledTestPublication(postId: string, userId: string) {
  const { rows } = await write<{ activity_id: string }>(sql`/* insertStalledTestPublication */
    INSERT INTO activitypub_post_publications
      (post_id, user_id, activity_id, content_sha256, updated_at)
    VALUES (${postId}, ${userId}, uuidv7(), sha256('stalled'), NOW() - INTERVAL '1 hour')
    RETURNING activity_id
  `)
  return rows[0]!.activity_id
}

/** Replaces the member's stored signing key with text that decrypts but cannot sign. */
export async function breakActorKey(userId: string): Promise<void> {
  const ciphertext = encryptSecret('not a key', `ap:actor-key:${userId}`)
  await write(sql`/* breakActorKey */
    UPDATE activitypub_actor_keys
    SET private_key_ciphertext = ${ciphertext}
    WHERE user_id = ${userId}`)
}

/** Gives the member's stored key another key id, so that id's owner collides with it. */
export async function setTestActorKeyId(userId: string, keyId: string): Promise<void> {
  await write(sql`/* setTestActorKeyId */
    UPDATE activitypub_actor_keys SET key_id = ${keyId} WHERE user_id = ${userId}`)
}
