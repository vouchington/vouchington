import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import {
  createPublishingMember,
  insertPublishablePost,
} from '@voucha/test-helpers/activitypub-publishing-fixtures'
import { readAllQueueJobs } from '@voucha/test-helpers/queue-jobs'
import { backgroundQueue } from '@voucha/test-helpers/shared-background-queue'
import { enqueueActivityPubPostSyncs } from './direct-activitypub-effects.mts'

describe('enqueueActivityPubPostSyncs', () => {
  it('checks only the posts of people who opted in', async () => {
    const member = await createPublishingMember()
    const [postId, anonymousPostId] = await Promise.all([
      insertPublishablePost(member.id),
      insertPublishablePost(member.id, { isAnonymous: true }),
    ])
    await enqueueActivityPubPostSyncs([postId, anonymousPostId], randomUUID())

    const synced = (await readAllQueueJobs(backgroundQueue)).flatMap(job => {
      const data = job.data as { postId?: string }
      return data.postId === postId || data.postId === anonymousPostId ? [data.postId] : []
    })
    expect(synced).toEqual([postId])
  })
})
