import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { syncPostPublication } from '@services/activitypub-delivery'
import {
  createPublishingMember,
  followFromSharedInbox,
  insertPublishablePost,
} from '@voucha/test-helpers/activitypub-publishing-fixtures'
import { distributeActivityPage } from './publishing.mts'

describe('publishing to a server with a shared inbox', () => {
  it('enqueues a post once for a server whose followers fall on two pages', async () => {
    const member = await createPublishingMember()
    const sharedInbox = `https://${randomUUID()}.example/inbox`
    for (const _ of [1, 2]) await followFromSharedInbox(member.id, sharedInbox, 10)
    const postId = await insertPublishablePost(member.id)
    const publication = (await syncPostPublication(postId))!
    const start = { kind: 'post' as const, postId, activityId: publication.activity_id }

    const first = await distributeActivityPage(start, 1)
    expect(first.result).toEqual({ enqueued: 1 })
    const second = await distributeActivityPage(first.next!, 1)
    expect(second).toEqual({ result: { enqueued: 0 } })
  })

  it('does not rely on a follow that may have landed behind the cursor', async () => {
    const member = await createPublishingMember()
    const sharedInbox = `https://${randomUUID()}.example/inbox`
    for (const _ of [1, 2]) await followFromSharedInbox(member.id, sharedInbox, 0)
    const postId = await insertPublishablePost(member.id)
    const publication = (await syncPostPublication(postId))!
    const start = { kind: 'post' as const, postId, activityId: publication.activity_id }

    const first = await distributeActivityPage(start, 1)
    expect((await distributeActivityPage(first.next!, 1)).result).toEqual({ enqueued: 1 })
  })
})
