import { describe, expect, it, onTestFinished } from 'vitest'
import {
  withCommittedPostgresTransactionForTest,
  withPostgresTransactionForTest,
} from '@voucha/test-helpers/postgres-transaction'
import {
  beginTransaction,
  createTestPost,
  insertOperationalLocalPostForTest,
  insertOperationalRemoteActorForTest,
  operationalRowExistsForTest,
  readOperationalLikeIdentityForTest,
} from '@voucha/test-helpers'
import {
  deleteTerminalLikeFixtureForTest,
  setTerminalActivityTimeForTest,
  scopeTerminalActivityQueryForTest,
  removeTerminalLikePayloadForTest,
} from '@voucha/test-helpers/activitypub-terminal-identities'
import { getTerminalActivityIdentityRetentionDays } from '@services/ap-inbox-activities/config'
import { createRemoteActorFixture } from '@voucha/test-helpers/ap-inbox-activity-fixtures'
import { recordLike, undoLike } from '@services/ap-post-likes'
import { rejectQuery } from '@voucha/test-helpers/injected-failures'
import {
  cleanupActivityPubTerminalIdentityPage,
  cleanupActivityPubTerminalIdentityPages,
} from '../cleanup-activitypub-tombstones.mts'

describe('retained Like activity terminal cleanup', () => {
  it('caps identity candidates, deletes their terminal payload first, and preserves active/recent cycles', async () => {
    await withPostgresTransactionForTest(async query => {
      const now = new Date()
      const cutoff = new Date(
        now.getTime() - getTerminalActivityIdentityRetentionDays() * 86_400_000,
      )
      const actor = await insertOperationalRemoteActorForTest(query, now)
      const verifiedActor = { id: actor.id, actor_uri: actor.actorUri }
      const { postId } = await insertOperationalLocalPostForTest(query)
      const oldId = `${actor.actorUri}/likes/old`
      const nextOldId = `${actor.actorUri}/likes/next-old`
      const recentId = `${actor.actorUri}/likes/recent`
      const activeId = `${actor.actorUri}/likes/active`
      const excludedId = `${actor.actorUri}/likes/excluded`
      await recordLike(postId, actor.id, oldId, { query })
      await undoLike(postId, verifiedActor, oldId, { query })
      await setTerminalActivityTimeForTest(query, 'like', oldId, new Date(cutoff.getTime() - 2))
      await recordLike(postId, actor.id, nextOldId, { query })
      await undoLike(postId, verifiedActor, nextOldId, { query })
      await setTerminalActivityTimeForTest(query, 'like', nextOldId, new Date(cutoff.getTime() - 1))
      await undoLike(postId, verifiedActor, recentId, { query })
      await setTerminalActivityTimeForTest(query, 'like', recentId, cutoff)
      await recordLike(postId, actor.id, activeId, { query })
      await undoLike(postId, verifiedActor, excludedId, { query })
      await setTerminalActivityTimeForTest(
        query,
        'like',
        excludedId,
        new Date(cutoff.getTime() - 3),
      )
      const oldIdentity = (await readOperationalLikeIdentityForTest(query, oldId))!
      const nextOldIdentity = (await readOperationalLikeIdentityForTest(query, nextOldId))!
      const recentIdentity = (await readOperationalLikeIdentityForTest(query, recentId))!
      const activeIdentity = (await readOperationalLikeIdentityForTest(query, activeId))!
      const excludedIdentity = (await readOperationalLikeIdentityForTest(query, excludedId))!
      const scoped = scopeTerminalActivityQueryForTest(query, 'like', [
        oldIdentity.id,
        nextOldIdentity.id,
        recentIdentity.id,
        activeIdentity.id,
      ])
      expect(
        await cleanupActivityPubTerminalIdentityPage(
          operation => operation(scoped),
          'like',
          cutoff,
          1,
        ),
      ).toBe(1)
      expect(await readOperationalLikeIdentityForTest(query, oldId)).toBeNull()
      expect(
        await operationalRowExistsForTest(query, 'activitypub_post_likes', oldIdentity.id),
      ).toBe(false)
      expect(await readOperationalLikeIdentityForTest(query, nextOldId)).toEqual(nextOldIdentity)
      expect(
        await operationalRowExistsForTest(query, 'activitypub_post_likes', nextOldIdentity.id),
      ).toBe(true)
      expect(await readOperationalLikeIdentityForTest(query, recentId)).toEqual(recentIdentity)
      expect(await readOperationalLikeIdentityForTest(query, activeId)).toEqual(activeIdentity)
      expect(
        await cleanupActivityPubTerminalIdentityPage(
          operation => operation(scoped),
          'like',
          cutoff,
          1,
        ),
      ).toBe(1)
      expect(await readOperationalLikeIdentityForTest(query, nextOldId)).toBeNull()
      expect(
        await cleanupActivityPubTerminalIdentityPage(
          operation => operation(scoped),
          'like',
          cutoff,
          1,
        ),
      ).toBe(0)
      expect(await readOperationalLikeIdentityForTest(query, excludedId)).toEqual(excludedIdentity)
      expect(
        await operationalRowExistsForTest(query, 'activitypub_post_likes', excludedIdentity.id),
      ).toBe(true)
    })
  })

  it.each(['visible child', 'foreign-key conflict'])(
    'preserves an expired Like identity after repeat Undo with %s',
    async overlap => {
      const actor = await createRemoteActorFixture()
      const { id: postId } = await createTestPost()
      const activityId = `${actor.actor_uri}/likes/overlapping-undo`
      const unreferencedId = `${actor.actor_uri}/likes/unreferenced`
      const now = new Date()
      const cutoff = new Date(
        now.getTime() - getTerminalActivityIdentityRetentionDays() * 86_400_000,
      )
      const terminalAt = new Date(cutoff.getTime() - 1)
      const [identity, unreferenced] = await withCommittedPostgresTransactionForTest(
        async query => {
          for (const id of [activityId, unreferencedId]) {
            await undoLike(postId, actor, id, { query })
            await setTerminalActivityTimeForTest(query, 'like', id, terminalAt)
          }
          return [
            (await readOperationalLikeIdentityForTest(query, activityId))!,
            (await readOperationalLikeIdentityForTest(query, unreferencedId))!,
          ] as const
        },
      )
      onTestFinished(async () => {
        await deleteTerminalLikeFixtureForTest(identity.id)
        await deleteTerminalLikeFixtureForTest(unreferenced.id)
      })

      let opened = 0
      let payloadWasRemoved = false
      const result = await cleanupActivityPubTerminalIdentityPages(
        'like',
        { now, batchSize: 2, maxBatches: 1 },
        async options => {
          opened += 1
          if (opened === 2) {
            payloadWasRemoved = await withPostgresTransactionForTest(
              async query =>
                !(await operationalRowExistsForTest(query, 'activitypub_post_likes', identity.id)),
            )
            await undoLike(postId, actor, activityId)
          }
          const query = await beginTransaction(options)
          const scoped = scopeTerminalActivityQueryForTest(query, 'like', [
            identity.id,
            unreferenced.id,
          ])
          return overlap === 'foreign-key conflict' && opened === 2
            ? rejectQuery(
                scoped,
                statement => statement.includes('/* deleteTerminalLikeIdentityPage */'),
                Object.assign(new Error('Like payload committed after the delete snapshot'), {
                  code: '23503',
                  constraint: 'fk_activitypub_post_likes__activity_scope',
                }),
              )
            : scoped
        },
      )

      expect(payloadWasRemoved).toBe(true)
      expect(result).toEqual({ deleted: 1, hasMore: false })
      await withPostgresTransactionForTest(async query => {
        expect(await readOperationalLikeIdentityForTest(query, activityId)).toEqual(identity)
        expect(
          await operationalRowExistsForTest(query, 'activitypub_post_likes', identity.id),
        ).toBe(true)
        expect(await readOperationalLikeIdentityForTest(query, unreferencedId)).toBeNull()
      })
    },
  )

  it('expires exact terminal replay scope after the shorter payload cleanup has removed its child', async () => {
    await withPostgresTransactionForTest(async query => {
      const now = new Date()
      const actor = await insertOperationalRemoteActorForTest(query, now)
      const { postId } = await insertOperationalLocalPostForTest(query)
      const activityId = `${actor.actorUri}/likes/payload-removed`
      await undoLike(postId, { id: actor.id, actor_uri: actor.actorUri }, activityId, { query })
      const identity = (await readOperationalLikeIdentityForTest(query, activityId))!
      const cutoff = new Date(
        now.getTime() - getTerminalActivityIdentityRetentionDays() * 86_400_000,
      )
      await setTerminalActivityTimeForTest(
        query,
        'like',
        activityId,
        new Date(cutoff.getTime() - 1),
      )
      await removeTerminalLikePayloadForTest(query, identity.id)
      const scoped = scopeTerminalActivityQueryForTest(query, 'like', [identity.id])
      expect(
        await cleanupActivityPubTerminalIdentityPage(
          operation => operation(scoped),
          'like',
          cutoff,
          1,
        ),
      ).toBe(1)
      expect(await readOperationalLikeIdentityForTest(query, activityId)).toBeNull()
    })
  })
})
