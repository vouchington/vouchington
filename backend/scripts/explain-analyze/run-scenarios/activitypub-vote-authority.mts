import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { beginTransaction, write } from '@data-stores/psql'
import { readActivityPubReplayFloor } from '@services/ap-inbox-activities/replay-floor'
import { recordInboxActivity } from '@services/ap-inbox-activities/record-activity'
import {
  reserveRemoteFollowCycle,
  markRemoteFollowUndone,
} from '@services/ap-inbox-activities/follow-cycles'
import { upsertElectionVotesShared } from '@services/elections-votes/shared/vote-upsert'
import { POST_ELECTION_CONFIG } from '@services/elections-votes/post/config'
import { TOPIC_ELECTION_CONFIG } from '@services/elections-votes/topic/config'
import { runAndCapture, seedUser, seedTopicId, seedPostId } from '../run-support.mts'
import { seedUuid } from '../seed-data/common.mts'
import { registerScenarioContract } from '../plan-expectations.mts'
import { withRolledBackCapture } from './rollback-capture.mts'

/** Fresh receipt identities and rollback keep both paired plans repeatable on the seeded corpus. */
export async function runActivityPubVoteAuthorityScenarios(): Promise<void> {
  registerScenarioContract('activitypub-receipt-floor-snapshot', {
    allowEmptyResult: true,
    expectations: [
      { kind: 'maxProcessedRows', relation: 'activitypub_replay_rejection_floors', max: 1 },
      { kind: 'maxProcessedRows', relation: 'activitypub_inbox_activities', max: 2 },
    ],
  })
  await runAndCapture(
    'activitypub-receipt-floor-snapshot',
    async () => {
      await using query = await beginTransaction()
      await readActivityPubReplayFloor(query)
      assert.equal(
        await recordInboxActivity(
          `https://remote.example/explain/${randomUUID()}`,
          'Announce',
          'https://remote.example/users/actor',
          { query, signedAt: new Date() },
        ),
        true,
      )
      await query.rollback()
    },
    undefined,
    ['readActivityPubReplayFloor', 'recordInboxActivity'],
  )

  registerScenarioContract('activitypub-follow-identity-constraints', {
    allowEmptyResult: true,
    expectations: [
      { kind: 'maxProcessedRows', relation: 'users', max: 2 },
      { kind: 'maxProcessedRows', relation: 'remote_actors', max: 2 },
      {
        kind: 'boundedIndexRead',
        relation: 'remote_actors',
        index: 'remote_actors_pkey',
        keys: ['id'],
        lookupQueries: ['reserveRemoteFollowCycle', 'markRemoteFollowUndone'],
      },
      { kind: 'maxProcessedRows', relation: 'activitypub_remote_follow_activities', max: 2 },
    ],
  })
  const noisePrefix = `https://remote.example/explain-follow-noise/${randomUUID()}`
  try {
    await using query = await beginTransaction()
    await query(
      `/* seedExplainRemoteFollowNoise */ INSERT INTO activitypub_remote_follow_activities
       (remote_actor_identity_id, target_user_id, activity_id)
     SELECT $1::uuid, $2::uuid, $3 || '/' || n FROM generate_series(1, 2000) AS n
     `,
      [seedUuid(0, '19'), seedUser.id, noisePrefix],
    )
    await query(
      '/* analyzeExplainRemoteFollowNoise */ ANALYZE activitypub_remote_follow_activities',
    )
    await runAndCapture(
      'activitypub-follow-identity-constraints',
      () =>
        withRolledBackCapture(query, async () => {
          const actor = {
            id: seedUuid(0, '19'),
            actor_uri: 'https://remote-follower-0.example/users/actor',
          }
          const id = `${actor.actor_uri}/activities/${randomUUID()}`
          await reserveRemoteFollowCycle(id, actor.id, seedUser.id, { query })
          await reserveRemoteFollowCycle(id, actor.id, seedUser.id, { query })
          assert.ok(await markRemoteFollowUndone(id, actor, seedUser.id, { query }))
        }),
      undefined,
      [
        'findConfirmedRemoteFollowActivityOwner',
        'reserveRemoteFollowCycle',
        'readRemoteFollowCycle',
        'confirmRemoteFollowActivity',
        'markRemoteFollowUndone',
      ],
      { transaction: query },
    )
  } finally {
    await write(
      '/* analyzeAfterExplainRemoteFollowNoise */ ANALYZE activitypub_remote_follow_activities',
    )
  }

  registerScenarioContract('election-vote-lifecycle-snapshot', {
    expectations: [
      { kind: 'maxProcessedRows', relation: 'users', max: 4 },
      { kind: 'maxProcessedRows', relation: 'topic_votes', max: 4 },
    ],
  })
  await runAndCapture(
    'election-vote-lifecycle-snapshot',
    async () => {
      await using query = await beginTransaction()
      await upsertElectionVotesShared(
        TOPIC_ELECTION_CONFIG,
        seedUser.id,
        [{ entityId: seedTopicId, score: -1 }],
        undefined,
        { query },
      )
      await query.rollback()
    },
    undefined,
    ['assertActiveElectionVoter', 'upsertElectionVotesShared'],
  )

  registerScenarioContract('post-vote-activitypub-like-identity', {
    expectations: [{ kind: 'maxProcessedRows', relation: 'post_votes', max: 12 }],
  })
  await runAndCapture(
    'post-vote-activitypub-like-identity',
    async () => {
      await using query = await beginTransaction()
      // Clear undoes the Like after the strength change. EXPLAIN replays each statement
      // independently against the seeded -1, so another -1 would be a no-op.
      for (const score of [1, 2, null] as const) {
        await upsertElectionVotesShared(
          POST_ELECTION_CONFIG,
          seedUser.id,
          [{ entityId: seedPostId, score }],
          undefined,
          { query },
        )
      }
      await query.rollback()
    },
    undefined,
    ['upsertElectionVotesShared'],
  )
}
