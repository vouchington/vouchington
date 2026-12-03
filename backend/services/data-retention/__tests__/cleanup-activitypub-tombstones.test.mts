import { describe, expect, it, onTestFinished } from 'vitest'
import {
  withCommittedPostgresTransactionForTest,
  withPostgresTransactionForTest,
} from '@voucha/test-helpers/postgres-transaction'
import {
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
import { cleanupActivityPubTerminalIdentityPage } from '../cleanup-activitypub-tombstones.mts'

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
      await recordLike(postId, actor.id, oldId, { query })
      await undoLike(postId, verifiedActor, oldId, { query })
      await setTerminalActivityTimeForTest(query, 'like', oldId, new Date(cutoff.getTime() - 2))
      await recordLike(postId, actor.id, nextOldId, { query })
      await undoLike(postId, verifiedActor, nextOldId, { query })
      await setTerminalActivityTimeForTest(query, 'like', nextOldId, new Date(cutoff.getTime() - 1))
      await undoLike(postId, verifiedActor, recentId, { query })
      await setTerminalActivityTimeForTest(query, 'like', recentId, cutoff)
      await recordLike(postId, actor.id, activeId, { query })
      const oldIdentity = (await readOperationalLikeIdentityForTest(query, oldId))!
      const nextOldIdentity = (await readOperationalLikeIdentityForTest(query, nextOldId))!
      const recentIdentity = (await readOperationalLikeIdentityForTest(query, recentId))!
      const activeIdentity = (await readOperationalLikeIdentityForTest(query, activeId))!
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
    })
  })

  it('preserves an expired Like identity when a repeat Undo restores its payload', async () => {
    const actor = await createRemoteActorFixture()
    const { id: postId } = await createTestPost()
    const activityId = `${actor.actor_uri}/likes/overlapping-undo`
    const cutoff = new Date(Date.now() - getTerminalActivityIdentityRetentionDays() * 86_400_000)
    const terminalAt = new Date(cutoff.getTime() - 1)
    const identity = await withCommittedPostgresTransactionForTest(async query => {
      await undoLike(postId, actor, activityId, { query })
      await setTerminalActivityTimeForTest(query, 'like', activityId, terminalAt)
      return (await readOperationalLikeIdentityForTest(query, activityId))!
    })
    onTestFinished(() => deleteTerminalLikeFixtureForTest(identity.id))

    const deleted = await cleanupActivityPubTerminalIdentityPage(
      async operation => {
        const result = await withCommittedPostgresTransactionForTest(query =>
          operation(scopeTerminalActivityQueryForTest(query, 'like', [identity.id])),
        )
        if (Array.isArray(result)) await undoLike(postId, actor, activityId)
        return result
      },
      'like',
      cutoff,
      1,
    )

    expect(deleted).toBe(0)
    await withPostgresTransactionForTest(async query => {
      expect(await readOperationalLikeIdentityForTest(query, activityId)).toEqual(identity)
      expect(await operationalRowExistsForTest(query, 'activitypub_post_likes', identity.id)).toBe(
        true,
      )
    })
  })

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
