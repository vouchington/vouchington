import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { getActorUri, getPostUri } from '@modules/activitypub-uris'
import type { DeliverActivityData } from '@queues/activitypub/enqueues/delivery'
import type { DistributeActivityData } from '@queues/activitypub/enqueues/publishing'
import {
  getPostPublication,
  listRecipientInboxPage,
  recordRecipientInbox,
  syncPostPublication,
} from '@services/activitypub-delivery'
import { listRemoteFollowerInboxPage } from '@services/remote-actors'
import { updateUserFields } from '@services/users'
import { stubActivityPubSocketForTest } from '@voucha/test-helpers/activitypub-outbound-fixtures'
import {
  ageTestDeparture,
  createPublishingMember,
  editTestPostText,
  followFromRemoteServer,
  insertPublishablePost,
  setTestPostReview,
} from '@voucha/test-helpers/activitypub-publishing-fixtures'
import { readAllQueueJobs } from '@voucha/test-helpers/queue-jobs'
import { deleteUserForTest } from '@voucha/test-helpers/services/users/delete-test-support'
import { backgroundQueue } from '@voucha/test-helpers/shared-background-queue'
import { deliverActivity } from './delivery.mts'
import { distributeActivityPage, syncPost } from './publishing.mts'

async function queuedDeliveries(memberId: string): Promise<DeliverActivityData[]> {
  const jobs = await readAllQueueJobs(backgroundQueue)
  return jobs
    .filter(job => job.name === 'activitypub.deliverActivity')
    .map(job => job.data as DeliverActivityData)
    .filter(data => data.sourceUserId === memberId)
}

/** Records the post's next activity and enqueues all of its deliveries. */
async function distribute(postId: string, pageSize = 100) {
  const publication = (await syncPostPublication(postId))!
  let data = { kind: 'post' as const, postId, activityId: publication.activity_id }
  let pages = 0
  for (;;) {
    pages++
    const page = await distributeActivityPage(data, pageSize)
    if (!page.next) return pages
    data = page.next as typeof data
  }
}

async function publishedScene() {
  const member = await createPublishingMember()
  const follower = await followFromRemoteServer(member.id)
  const postId = await insertPublishablePost(member.id)
  await distribute(postId)
  const [create] = await queuedDeliveries(member.id)
  return { member, follower, postId, create: create! }
}

describe('publishing to ActivityPub servers', () => {
  it('reaches every follower across pages', async () => {
    const member = await createPublishingMember()
    const followers = await Promise.all([1, 2, 3].map(() => followFromRemoteServer(member.id)))
    const postId = await insertPublishablePost(member.id)

    expect(await distribute(postId, 2)).toBe(2)
    expect((await queuedDeliveries(member.id)).map(data => data.inboxUrl).toSorted()).toEqual(
      followers.map(follower => follower.inbox_url).toSorted(),
    )
    expect((await getPostPublication(postId))?.distributed_at).toBeInstanceOf(Date)
  })

  it('leaves images out of the excerpt', async () => {
    const captured = stubActivityPubSocketForTest()
    const { postId, create } = await publishedScene()
    await editTestPostText(
      postId,
      'Before ![chart [1]](https://img.example/a_(b).png "Title") middle ![](https://img.example/c.png) [![Photo](https://img.example/d.png)](https://page.example) after [a link](https://kept.example).',
    )

    await deliverActivity(create)
    const { content } = JSON.parse(captured[0]!.body).object
    expect(content).toContain('Before middle after a link.')
    expect(content).not.toContain('img.example')
  })

  it('sends the text the post has when the job runs, and remembers the server', async () => {
    const captured = stubActivityPubSocketForTest()
    const { member, follower, postId, create } = await publishedScene()
    await editTestPostText(postId, 'Text at delivery.')

    expect(await deliverActivity(create)).toEqual({ delivered: true })
    const body = JSON.parse(captured[0]!.body)
    expect(body).toMatchObject({ type: 'Create', object: { id: getPostUri(postId) } })
    expect(body.object.content).toContain('Text at delivery.')
    expect((await listRecipientInboxPage(member.id, null, 10)).map(row => row.inbox_url)).toEqual([
      follower.inbox_url,
    ])
  })

  it('sends nothing about a post that was hidden after the job was enqueued', async () => {
    const captured = stubActivityPubSocketForTest()
    const { postId, create } = await publishedScene()
    await setTestPostReview(postId, 'rejected')

    expect(await deliverActivity(create)).toEqual({ delivered: false, reason: 'superseded' })
    expect(captured).toEqual([])
    // Had the post been hidden a moment later, its deletion would need this server.
    expect(await listRecipientInboxPage(create.sourceUserId, null, 10)).toHaveLength(1)
  })

  it('sends the text again when an edit was undone after it was recorded', async () => {
    const { postId } = await publishedScene()
    await editTestPostText(postId, 'Edited text.')
    const edit = (await syncPostPublication(postId))!
    await editTestPostText(postId, 'Original text.')
    await distributeActivityPage({ kind: 'post', postId, activityId: edit.activity_id }, 100)

    const latest = (await getPostPublication(postId))!
    expect(latest.activity_id).not.toBe(edit.activity_id)
    expect(latest.content_sha256.equals(edit.content_sha256)).toBe(false)
  })

  it('sends a deletion to a server that no longer has a follower', async () => {
    const { member, postId } = await publishedScene()
    const formerServer = `https://${randomUUID()}.example/inbox`
    await recordRecipientInbox(member.id, formerServer)
    await setTestPostReview(postId, 'rejected')
    await distribute(postId)

    expect(await queuedDeliveries(member.id)).toContainEqual(
      expect.objectContaining({ activityType: 'Delete', inboxUrl: formerServer, postId }),
    )
  })
})

describe('syncPost', () => {
  it('starts one distribution for a change, and none when nothing changed', async () => {
    const member = await createPublishingMember()
    const postId = await insertPublishablePost(member.id)

    expect(await syncPost(postId)).toEqual({ activity: 'Create' })
    expect(await syncPost(postId)).toEqual({ activity: null })
    const distributions = (await readAllQueueJobs(backgroundQueue)).filter(
      job =>
        job.name === 'activitypub.distributeActivity' &&
        (job.data as { postId?: string }).postId === postId,
    )
    expect(distributions).toHaveLength(1)
  })
})

describe('leaving', () => {
  it('ends the follows, tells each server once, and forgets it after it answered', async () => {
    const captured = stubActivityPubSocketForTest()
    const { member, follower, create } = await publishedScene()
    await deliverActivity(create)
    await updateUserFields(member.id, { is_fediverse_federation_enabled: false })
    await distributeActivityPage({ kind: 'farewell', userId: member.id }, 100)

    expect(await listRemoteFollowerInboxPage(member.id, null, 10)).toEqual([])
    const farewell = (await queuedDeliveries(member.id)).find(
      data => data.activityType === 'Leave',
    )!
    expect(farewell.inboxUrl).toBe(follower.inbox_url)
    const farewellJob = (await readAllQueueJobs(backgroundQueue)).find(
      job => (job.data as { activityId?: string }).activityId === farewell.activityId,
    )
    expect(farewellJob?.opts.ordering?.key).toMatch(/^activitypub:retry:[0-9a-f]{32}$/)
    expect(await deliverActivity(farewell)).toEqual({ delivered: true })
    expect(JSON.parse(captured.at(-1)!.body)).toMatchObject({
      type: 'Delete',
      object: getActorUri(member.id),
    })
    expect(await listRecipientInboxPage(member.id, null, 10)).toEqual([])
  })

  it('still sends the deletion of a post that was waiting when its author left', async () => {
    const captured = stubActivityPubSocketForTest()
    const { member, postId, create } = await publishedScene()
    await deliverActivity(create)
    await setTestPostReview(postId, 'rejected')
    await distribute(postId)
    const deletion = (await queuedDeliveries(member.id)).find(
      data => data.activityType === 'Delete',
    )!
    await updateUserFields(member.id, { is_fediverse_federation_enabled: false })

    expect(await deliverActivity(deletion)).toEqual({ delivered: true })
    expect(JSON.parse(captured.at(-1)!.body)).toMatchObject({ type: 'Delete' })
  })

  it('does not erase a member who opted in again before the job ran', async () => {
    const captured = stubActivityPubSocketForTest()
    const { member, follower } = await publishedScene()
    const farewell = {
      activityId: randomUUID(),
      activityType: 'Leave' as const,
      sourceUserId: member.id,
      inboxUrl: follower.inbox_url,
    }

    expect(await deliverActivity(farewell)).toEqual({
      delivered: false,
      reason: 'federation-enabled',
    })
    expect(captured).toEqual([])
  })

  it('says goodbye for a deleted account, still signed', async () => {
    const captured = stubActivityPubSocketForTest()
    const { member, follower, create } = await publishedScene()
    await deliverActivity(create)
    await deleteUserForTest(member, member)

    const jobs = await readAllQueueJobs(backgroundQueue)
    expect(jobs.map(job => job.data)).toContainEqual({ kind: 'farewell', userId: member.id })

    expect(
      await deliverActivity({
        activityId: randomUUID(),
        activityType: 'Leave',
        sourceUserId: member.id,
        inboxUrl: follower.inbox_url,
      }),
    ).toEqual({ delivered: true })
    expect(captured).toHaveLength(2)
  })
})

describe('coming back', () => {
  async function leaveAndReturn(memberId: string) {
    await updateUserFields(memberId, { is_fediverse_federation_enabled: false })
    await ageTestDeparture(memberId, 1)
    return () => updateUserFields(memberId, { is_fediverse_federation_enabled: true })
  }

  async function syncQueuedReturn(memberId: string) {
    const jobs = await readAllQueueJobs(backgroundQueue)
    const queued = jobs.find(job => {
      const data = job.data as { kind?: string; userId?: string }
      return data.kind === 'return' && data.userId === memberId
    })!
    await distributeActivityPage(queued.data as DistributeActivityData, 100)
    return (await readAllQueueJobs(backgroundQueue))
      .filter(job => job.name === 'activitypub.syncPost')
      .map(job => (job.data as { postId: string }).postId)
  }

  it('deletes a post elsewhere that was removed while its author was out', async () => {
    const { member, create, postId } = await publishedScene()
    stubActivityPubSocketForTest()
    await deliverActivity(create)
    const comeBack = await leaveAndReturn(member.id)
    await setTestPostReview(postId, 'rejected')
    expect(await syncPost(postId)).toEqual({ activity: null })
    await comeBack()

    expect(await syncQueuedReturn(member.id)).toContain(postId)
    expect(await syncPost(postId)).toEqual({ activity: 'Delete' })
  })

  it('never sends the text of a post from before the return', async () => {
    const captured = stubActivityPubSocketForTest()
    const { member, create, postId } = await publishedScene()
    await (
      await leaveAndReturn(member.id)
    )()
    await editTestPostText(postId, 'Edited after coming back.')

    expect(await syncPost(postId)).toEqual({ activity: null })
    expect(await deliverActivity(create)).toEqual({ delivered: false, reason: 'superseded' })
    expect(captured).toEqual([])
  })
})
