import { beginTransaction } from '@data-stores/psql'
import { seedUuid } from './common.mts'

export const REMOTE_FOLLOWER_SEED_COUNT = 100_000
export const REMOTE_FOLLOWER_TABLE_TAG = '19'
export const REMOTE_FOLLOWER_TARGET_SPREAD_COUNT = 1000
/** These followers have a recorded follow activity. Other scenarios change the first follower. */
export const REMOTE_FOLLOWER_RECORDED_INDEXES = Array.from({ length: 501 }, (_, i) => 10_000 + i)
/** These followers share an inbox, have no recorded follow, and are more than a lookup reads. */
export const REMOTE_FOLLOWER_SHARED_INBOX = 'https://remote-follower-shared.example/inbox'
const SHARED_INBOX_INDEXES = Array.from({ length: 100 }, (_, i) => 20_000 + i)

export async function seedRemoteFollowers(count = REMOTE_FOLLOWER_SEED_COUNT): Promise<void> {
  console.log(`Seeding ${count} remote ActivityPub followers...`)
  const targetUserId = seedUuid(0, '01')
  await using transaction = await beginTransaction()
  for (let start = 0; start < count; start += 1000) {
    const batchSize = Math.min(1000, count - start)
    const actorValues: unknown[] = []
    const actorRows: string[] = []
    const identityValues: unknown[] = []
    const identityRows: string[] = []
    const relationValues: unknown[] = []
    const relationRows: string[] = []
    for (let offset = 0; offset < batchSize; offset++) {
      const index = start + offset
      const actorId = seedUuid(index, REMOTE_FOLLOWER_TABLE_TAG)
      const actorUri = `https://remote-follower-${index}.example/users/actor`
      actorValues.push(
        actorId,
        `${actorUri}#main-key`,
        'explain-seed-public-key',
        `${actorUri}/inbox`,
      )
      const actorBase = actorValues.length - 3
      actorRows.push(`($${actorBase}, $${actorBase + 1}, $${actorBase + 2}, $${actorBase + 3})`)
      identityValues.push(actorId, actorUri)
      const identityBase = identityValues.length - 1
      identityRows.push(`($${identityBase}, $${identityBase + 1})`)

      relationValues.push(actorId, targetUserId, targetUserId)
      const relationBase = relationValues.length - 2
      relationRows.push(`($${relationBase}, $${relationBase + 1}, $${relationBase + 2})`)
    }

    await transaction(
      `/* seedExplainData */ INSERT INTO remote_actor_identities (id, actor_uri)
         VALUES ${identityRows.join(', ')} ON CONFLICT DO NOTHING`,
      identityValues,
    )
    await transaction(
      `/* seedExplainData */ INSERT INTO remote_actors
           (id, key_id, public_key_pem, inbox_url)
         VALUES ${actorRows.join(', ')} ON CONFLICT DO NOTHING`,
      actorValues,
    )
    await transaction(
      `/* seedExplainData */ INSERT INTO relation__remote_actor__follow__user
           (subject_id, object_id, created_by_id)
         VALUES ${relationRows.join(', ')} ON CONFLICT DO NOTHING`,
      relationValues,
    )
  }

  const recordedIds = REMOTE_FOLLOWER_RECORDED_INDEXES.filter(index => index < count).map(index =>
    seedUuid(index, REMOTE_FOLLOWER_TABLE_TAG),
  )
  await transaction(
    `/* seedExplainData */ INSERT INTO activitypub_remote_follow_activities
         (id, activity_id, remote_actor_identity_id, target_user_id)
       SELECT actor_id, 'https://remote-follower.example/follows/' || actor_id, actor_id, $2
       FROM unnest($1::uuid[]) AS actor_id
       ON CONFLICT DO NOTHING`,
    [recordedIds, targetUserId],
  )
  await transaction(
    `/* seedExplainData */ UPDATE relation__remote_actor__follow__user
       SET inbound_follow_activity_row_id = subject_id
       WHERE subject_id = ANY($1::uuid[]) AND object_id = $2`,
    [recordedIds, targetUserId],
  )

  await transaction(
    `/* seedExplainData */ UPDATE remote_actors SET shared_inbox_url = $2 WHERE id = ANY($1::uuid[])`,
    [
      SHARED_INBOX_INDEXES.map(index => seedUuid(index, REMOTE_FOLLOWER_TABLE_TAG)),
      REMOTE_FOLLOWER_SHARED_INBOX,
    ],
  )

  const targetSpreadCount = Math.min(count, REMOTE_FOLLOWER_TARGET_SPREAD_COUNT)
  const targetSpreadValues: string[] = []
  const targetSpreadRows: string[] = []
  for (let index = 0; index < targetSpreadCount; index++) {
    const remoteActorId = seedUuid(index, REMOTE_FOLLOWER_TABLE_TAG)
    const spreadUserId = seedUuid(index + 1, '01')
    targetSpreadValues.push(remoteActorId, spreadUserId, spreadUserId)
    const targetSpreadBase = targetSpreadValues.length - 2
    targetSpreadRows.push(
      `($${targetSpreadBase}, $${targetSpreadBase + 1}, $${targetSpreadBase + 2})`,
    )
  }
  if (targetSpreadRows.length > 0) {
    await transaction(
      `/* seedExplainData */ INSERT INTO relation__remote_actor__follow__user
           (subject_id, object_id, created_by_id)
         VALUES ${targetSpreadRows.join(', ')} ON CONFLICT DO NOTHING`,
      targetSpreadValues,
    )
  }
  await transaction.commit()
}
