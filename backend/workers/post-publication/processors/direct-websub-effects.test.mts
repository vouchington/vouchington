import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { RSS_FEEDS_WEBSUB_PING_JOB } from '@queues/background/enqueues/rss-feeds-jobs'
import { rssWebsubPublisherConfig } from '@services/rss-xml/websub/config'
import {
  createPublishingMember,
  insertPublishablePost,
} from '@voucha/test-helpers/activitypub-publishing-fixtures'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { readAllQueueJobs } from '@voucha/test-helpers/queue-jobs'
import { backgroundQueue } from '@voucha/test-helpers/shared-background-queue'
import { enqueueWebsubPings } from './direct-websub-effects.mts'

const WINDOW_SECONDS = 60
const EDGE_AND_SEARCH_CACHE_MS = 360_000

async function authorPings(userId: string) {
  return (await readAllQueueJobs(backgroundQueue)).filter(
    job =>
      job.name === RSS_FEEDS_WEBSUB_PING_JOB.name && (job.data as { id?: string }).id === userId,
  )
}

function setPublishing(isEnabled: boolean) {
  onTestFinished(
    overrideDynamicConfigFieldsForTest(rssWebsubPublisherConfig, {
      is_enabled: isEnabled,
      ping_window_seconds: WINDOW_SECONDS,
    }),
  )
}

describe('enqueueWebsubPings', () => {
  it('joins the changes of one window and pings after the caches expire', async () => {
    setPublishing(true)
    const member = await createPublishingMember()
    const postIds = [await insertPublishablePost(member.id), await insertPublishablePost(member.id)]
    const windowStart = Math.ceil(Date.now() / 60_000) * 60_000
    const now = vi.spyOn(Date, 'now')
    onTestFinished(() => now.mockRestore())

    now.mockReturnValue(windowStart + 1_000)
    await enqueueWebsubPings({ postIds: [postIds[0]!], rssFeedItemIds: [] })
    now.mockReturnValue(windowStart + 59_000)
    await enqueueWebsubPings({ postIds: [postIds[1]!], rssFeedItemIds: [] })
    const [ping, ...others] = await authorPings(member.id)
    expect(others).toEqual([])
    expect(ping!.data).toEqual({ scope: 'posts_user', id: member.id, postType: 'discussion' })
    // Later than the caches of the last change in the window, not only of the first.
    expect(ping!.opts.delay).toBeGreaterThan(59_000 + EDGE_AND_SEARCH_CACHE_MS)

    now.mockReturnValue(windowStart + 61_000)
    await enqueueWebsubPings({ postIds, rssFeedItemIds: [] })
    expect(await authorPings(member.id)).toHaveLength(2)
  })

  it('queues nothing while publishing is off', async () => {
    setPublishing(false)
    const member = await createPublishingMember()
    const postId = await insertPublishablePost(member.id)
    await enqueueWebsubPings({ postIds: [postId], rssFeedItemIds: [] })
    expect(await authorPings(member.id)).toEqual([])
  })
})
