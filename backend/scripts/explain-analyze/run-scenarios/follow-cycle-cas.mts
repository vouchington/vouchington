import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { beginTransaction } from '@data-stores/psql'
import { getEntityRelationMetadataOrThrow, upsertEntityRelation } from '@services/entity-relations'
import {
  markRemoteFollowUndone,
  readRemoteFollowCyclePointer,
  reserveRemoteFollowCycle,
  retireRemoteFollowCycle,
} from '@services/ap-inbox-activities/follow-cycles'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture } from '../run-support.mts'
import { seedUuid } from '../seed-data/common.mts'
import { withRolledBackCapture } from './rollback-capture.mts'

const relation = getEntityRelationMetadataOrThrow({
  subjectType: 'remote_actor',
  predicate: 'follow',
  objectType: 'user',
})
const actor = { id: seedUuid(0, '19'), actor_uri: 'https://remote-follower-0.example/users/actor' }
const targetId = seedUuid(19_991, '01')
const activity = () => `${actor.actor_uri}/activities/explain-${randomUUID()}`

/** Capture fresh insert, replacement CAS, and Undo-before-Follow confirmation. */
export async function runFollowCycleCasScenarios(): Promise<void> {
  await using query = await beginTransaction()
  const existing = await query<{ present: boolean }>(
    `/* checkExplainFollowPair */ SELECT EXISTS (SELECT 1 FROM relation__remote_actor__follow__user
     WHERE subject_id = $1::uuid AND object_id = $2::uuid) AS present`,
    [actor.id, targetId],
  )
  if (existing.rows[0]?.present) throw new Error('Explain Follow pair must be unused')
  const firstActivity = activity()
  const secondActivity = activity()
  const undoActivity = activity()
  const firstId = (await reserveRemoteFollowCycle(firstActivity, actor.id, targetId, { query })).id
  const secondId = (await reserveRemoteFollowCycle(secondActivity, actor.id, targetId, { query }))
    .id
  const scopes = [
    'activitypub-follow-cas-insert',
    'activitypub-follow-cas-replace',
    'activitypub-follow-confirm-tombstone',
  ] as const
  for (const id of scopes)
    registerScenarioContract(id, {
      allowEmptyResult: true,
      expectations: [
        { kind: 'maxProcessedRows', relation: 'relation__remote_actor__follow__user', max: 4 },
        { kind: 'maxProcessedRows', relation: 'activitypub_remote_follow_activities', max: 4 },
      ],
    })
  await runAndCapture(
    'activitypub-follow-cas-insert',
    () =>
      withRolledBackCapture(query, async () => {
        const prior = await readRemoteFollowCyclePointer(actor.id, targetId, { query })
        assert.equal(prior, null)
        const rows = await upsertEntityRelation(null, relation, actor, [{ id: targetId }], {
          query,
          origin: 'remote',
          remoteFollowCycle: { expectedId: prior, nextId: firstId },
        })
        assert.equal(rows.length, 1)
      }),
    undefined,
    ['readRemoteFollowCyclePointer', 'installRemoteFollowCycle'],
    { transaction: query },
  )
  await upsertEntityRelation(null, relation, actor, [{ id: targetId }], {
    query,
    origin: 'remote',
    remoteFollowCycle: { expectedId: null, nextId: firstId },
  })
  await runAndCapture(
    'activitypub-follow-cas-replace',
    () =>
      withRolledBackCapture(query, async () => {
        const prior = await readRemoteFollowCyclePointer(actor.id, targetId, { query })
        assert.equal(prior, firstId)
        await retireRemoteFollowCycle(firstId, { query })
        const rows = await upsertEntityRelation(null, relation, actor, [{ id: targetId }], {
          query,
          origin: 'remote',
          remoteFollowCycle: { expectedId: prior, nextId: secondId },
        })
        assert.equal(rows.length, 1)
      }),
    undefined,
    ['readRemoteFollowCyclePointer', 'retireRemoteFollowCycle', 'installRemoteFollowCycle'],
    { transaction: query },
  )
  assert.ok(await markRemoteFollowUndone(undoActivity, actor, targetId, { query }))
  await runAndCapture(
    'activitypub-follow-confirm-tombstone',
    () =>
      withRolledBackCapture(query, async () => {
        assert.equal(
          (await reserveRemoteFollowCycle(undoActivity, actor.id, targetId, { query })).isUndone,
          true,
        )
      }),
    undefined,
    'confirmRemoteFollowActivity',
    { transaction: query },
  )
}
