import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { getActorUri } from '@modules/activitypub-uris'
import { listRemoteFollowerInboxPage } from '@services/remote-actors'
import {
  createFederatedUser,
  createRemoteActorFixture,
} from '@voucha/test-helpers/ap-inbox-activity-fixtures'
import { endRemoteFollowsOfMember } from './end-member-follows.mts'
import { recordAndDispatchInboundActivity } from './record-and-dispatch.mts'

describe('endRemoteFollowsOfMember', () => {
  it('ends the follow for good: a replay of the same Follow does not restore it', async () => {
    const [actor, member] = await Promise.all([createRemoteActorFixture(), createFederatedUser()])
    const follow = (id: string) => ({
      id,
      type: 'Follow',
      actor: actor.actor_uri,
      object: getActorUri(member.id),
      signedAt: new Date(),
    })
    const firstId = `${actor.actor_uri}/follows/${randomUUID()}`
    const followers = async () =>
      (await listRemoteFollowerInboxPage(member.id, null, 10)).map(row => row.remoteActorId)
    await recordAndDispatchInboundActivity(actor, follow(firstId))
    expect(await followers()).toEqual([actor.id])

    expect(await endRemoteFollowsOfMember(member.id, 10)).toBe(1)
    expect(await endRemoteFollowsOfMember(member.id, 10)).toBe(0)
    const replay = await recordAndDispatchInboundActivity(actor, follow(firstId))
    expect(replay).not.toHaveProperty('postCommitEnqueue')
    expect(await followers()).toEqual([])

    await recordAndDispatchInboundActivity(actor, follow(`${firstId}/again`))
    expect(await followers()).toEqual([actor.id])
  })
})
