import { describe, expect, it } from 'vitest'
import { bookmarkEntity } from '@services/bookmarks/upsert'
import {
  createRandomString,
  createTestUser,
  insertTestPost,
  setEntityRelationCreatedAt,
} from '@voucha/test-helpers'
import {
  probeWritePool,
  withOnlyOneWritePoolClientAvailable,
} from '../../test-helpers/write-pool-probe.mts'
import { reconcileNotificationsForPost } from './reconcile-post.mts'

describe('notification reconciliation and the write pool', () => {
  it('lets another write use the only pool connection while delivering a notification', async () => {
    const author = await createTestUser()
    const subscriber = await createTestUser()
    const postCreatedAt = new Date()
    await bookmarkEntity(subscriber, 'user', { id: author.id }, 'subscribe')
    await setEntityRelationCreatedAt(
      'relation__user__subscribe__user',
      subscriber.id,
      author.id,
      new Date(postCreatedAt.getTime() - 1_000),
    )
    const postId = await insertTestPost({
      createdById: author.id,
      createdAt: postCreatedAt,
      title: 'Delivery pool probe',
      markdown: 'Test delivery while another write needs the connection.',
      slug: `notification-pool-probe-${createRandomString(10)}`,
    })

    const result = await withOnlyOneWritePoolClientAvailable(() =>
      reconcileNotificationsForPost(postId, {
        onCreatedNotifications: async batch => {
          expect(batch.map(row => row.user_id)).toEqual([subscriber.id])
          expect(await probeWritePool(7155)).toBe(7155)
        },
      }),
    )

    expect(result.created).toBe(1)
  })
})
