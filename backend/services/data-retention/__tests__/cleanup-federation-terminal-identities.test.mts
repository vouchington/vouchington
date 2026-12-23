import { describe, expect, it, onTestFinished } from 'vitest'
import { randomUUID } from 'node:crypto'
import {
  createFederatedUser,
  createRemoteActorFixture,
} from '@voucha/test-helpers/ap-inbox-activity-fixtures'
import {
  withCommittedPostgresTransactionForTest,
  withPostgresTransactionForTest,
} from '@voucha/test-helpers/postgres-transaction'
import {
  readFollowCyclePointerForTest,
  readTerminalActivityIdentitiesForTest,
  scopeTerminalActivityQueryForTest,
  setTerminalActivityTimeForTest,
} from '@voucha/test-helpers/activitypub-terminal-identities'
import { deleteTerminalRetentionFixtureForTest } from '@voucha/test-helpers/terminal-retention-cleanup'
import { dispatchInboundActivity } from '@services/ap-inbox-activities/dispatch-activity'
import {
  activityPubInboxConfig,
  getMaximumActivityAgeDays,
  getTerminalActivityIdentityRetentionDays,
  MAXIMUM_ACTIVITY_AGE_DAYS_LIMIT,
} from '@services/ap-inbox-activities/config'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { getActorUri } from '@modules/activitypub-uris'
import { cleanupActivityPubTerminalIdentityPage } from '../cleanup-activitypub-tombstones.mts'

const activityId = () => `https://remote.example/activities/${randomUUID()}`

describe('finite ActivityPub terminal identity retention', () => {
  it('expires only old terminal Follow identities from transition time, preserving active cycles', async () => {
    const actor = await createRemoteActorFixture()
    const target = getActorUri((await createFederatedUser()).id)
    const [oldId, recentId, activeId] = [activityId(), activityId(), activityId()]
    for (const id of [oldId!, recentId!]) {
      await dispatchInboundActivity(actor, {
        id,
        type: 'Follow',
        actor: actor.actor_uri,
        object: target,
      })
      await dispatchInboundActivity(actor, {
        id: activityId(),
        type: 'Undo',
        actor: actor.actor_uri,
        object: { id, type: 'Follow', object: target },
      })
    }
    await dispatchInboundActivity(actor, {
      id: activeId!,
      type: 'Follow',
      actor: actor.actor_uri,
      object: target,
    })
    const now = new Date()
    const cutoff = new Date(now.getTime() - getTerminalActivityIdentityRetentionDays() * 86_400_000)
    await withPostgresTransactionForTest(async query => {
      await setTerminalActivityTimeForTest(query, oldId!, new Date(cutoff.getTime() - 1))
      await setTerminalActivityTimeForTest(query, recentId!, cutoff)
      const before = await readTerminalActivityIdentitiesForTest(query, [
        oldId!,
        recentId!,
        activeId!,
      ])
      const scoped = scopeTerminalActivityQueryForTest(
        query,
        before.map(row => row.id),
      )
      expect(await cleanupActivityPubTerminalIdentityPage(scoped, cutoff, 1)).toBe(1)
      const after = await readTerminalActivityIdentitiesForTest(query, [
        oldId!,
        recentId!,
        activeId!,
      ])
      expect(after.map(row => row.activityId).toSorted()).toEqual([recentId, activeId].toSorted())
      expect(after.find(row => row.activityId === activeId)!.terminalAt).toBeNull()
    })
  })

  it('marks each displaced Follow id terminal while keeping the latest cycle live', async () => {
    const actor = await createRemoteActorFixture()
    const target = getActorUri((await createFederatedUser()).id)
    const ids = [activityId(), activityId(), activityId()]
    for (const id of ids)
      await dispatchInboundActivity(actor, {
        id,
        type: 'Follow',
        actor: actor.actor_uri,
        object: target,
      })
    await withPostgresTransactionForTest(async query => {
      const rows = await readTerminalActivityIdentitiesForTest(query, ids)
      expect(rows.filter(row => row.terminalAt === null).map(row => row.activityId)).toEqual([
        ids[2],
      ])
      expect(rows.filter(row => row.terminalAt !== null)).toHaveLength(2)
    })
  })

  it('expires an undone Follow cycle by clearing only its optional relation pointer', async () => {
    const actor = await createRemoteActorFixture()
    const user = await createFederatedUser()
    const id = activityId()
    await dispatchInboundActivity(actor, {
      id,
      type: 'Follow',
      actor: actor.actor_uri,
      object: getActorUri(user.id),
    })
    await dispatchInboundActivity(actor, {
      id: activityId(),
      type: 'Undo',
      actor: actor.actor_uri,
      object: { id, type: 'Follow', object: getActorUri(user.id) },
    })
    const cutoff = new Date(Date.now() - getTerminalActivityIdentityRetentionDays() * 86_400_000)
    await withPostgresTransactionForTest(async query => {
      await setTerminalActivityTimeForTest(query, id, new Date(cutoff.getTime() - 1))
      const [identity] = await readTerminalActivityIdentitiesForTest(query, [id])
      expect(await readFollowCyclePointerForTest(query, actor.id, user.id)).toMatchObject({
        inbound_follow_activity_row_id: identity!.id,
      })
      expect(
        await cleanupActivityPubTerminalIdentityPage(
          scopeTerminalActivityQueryForTest(query, [identity!.id]),
          cutoff,
          1,
        ),
      ).toBe(1)
      expect(await readFollowCyclePointerForTest(query, actor.id, user.id)).toEqual({
        subject_id: actor.id,
        object_id: user.id,
        inbound_follow_activity_row_id: null,
      })
    })
  })

  it('installs a fresh Follow when retention clears the observed expired cycle', async () => {
    const actor = await createRemoteActorFixture()
    const user = await createFederatedUser()
    const old = {
      id: activityId(),
      type: 'Follow',
      actor: actor.actor_uri,
      object: getActorUri(user.id),
    }
    const undoId = activityId()
    const replacement = { ...old, id: activityId() }
    onTestFinished(() =>
      deleteTerminalRetentionFixtureForTest({
        actorId: actor.id,
        actorUri: actor.actor_uri,
        userId: user.id,
        activityIds: [old.id, undoId, replacement.id],
      }),
    )
    await dispatchInboundActivity(actor, old)
    await dispatchInboundActivity(actor, {
      id: undoId,
      type: 'Undo',
      actor: actor.actor_uri,
      object: old,
    })
    const cutoff = new Date(Date.now() - getTerminalActivityIdentityRetentionDays() * 86_400_000)
    const expired = await withCommittedPostgresTransactionForTest(async query => {
      await setTerminalActivityTimeForTest(query, old.id, new Date(cutoff.getTime() - 1))
      return (await readTerminalActivityIdentitiesForTest(query, [old.id]))[0]!
    })
    await withPostgresTransactionForTest(
      async query => {
        await dispatchInboundActivity(actor, replacement, { query })
        const [identity] = await readTerminalActivityIdentitiesForTest(query, [replacement.id])
        expect(identity?.terminalAt).toBeNull()
        expect(await readFollowCyclePointerForTest(query, actor.id, user.id)).toMatchObject({
          inbound_follow_activity_row_id: identity?.id,
        })
      },
      {
        marker: '/* readRemoteFollowCyclePointer */',
        complete: async () => {
          expect(
            await withCommittedPostgresTransactionForTest(cleanup =>
              cleanupActivityPubTerminalIdentityPage(
                scopeTerminalActivityQueryForTest(cleanup, [expired.id]),
                cutoff,
                1,
              ),
            ),
          ).toBe(1)
        },
      },
    )
    await withPostgresTransactionForTest(async query => {
      expect(await readTerminalActivityIdentitiesForTest(query, [old.id])).toEqual([])
    })
  })

  it('keeps terminal retention beyond a later increase of the replay window', () => {
    onTestFinished(
      overrideDynamicConfigFieldsForTest(activityPubInboxConfig, {
        maximum_activity_age_days: MAXIMUM_ACTIVITY_AGE_DAYS_LIMIT,
        terminal_identity_retention_days: 1,
      }),
    )
    expect(getTerminalActivityIdentityRetentionDays()).toBeGreaterThan(getMaximumActivityAgeDays())
  })
})
