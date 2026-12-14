import { trackBulkEnqueues } from '@voucha/test-helpers/services/entity-relations/bulk-enqueues'
import { runEntityRelationNotificationTestTransaction } from '@voucha/test-helpers/data-stores/psql/entity-relation-notification-transactions'
import { getEntityRelationMetadataOrThrow } from './metadata.mts'
import { upsertEntityRelation } from './upsert.mts'
import { ANONYMOUS_ENTITY_RELATION_VIEWER } from './viewer.mts'
import { getEntityRelations } from './query.mts'
import {
  createTestPost,
  createTestTopic,
  createTestUser,
  readAllQueueJobs,
} from '@voucha/test-helpers'
import { background } from '@queues/background/queues'
import { describe, expect, it, vi } from 'vitest'

function hasPostNotification(
  jobs: Awaited<ReturnType<typeof background.getJobs>>,
  postId: string,
): boolean {
  return jobs.some(
    job =>
      job.name === 'notifications.processReconcilePostNotifications' &&
      (job.data as { postId: string }).postId === postId,
  )
}

describe('entity-relation notification transaction ownership', () => {
  it('defers post category notifications to the borrowed owner commit and drops them on rollback', async () => {
    const creator = await createTestUser()
    const post = await createTestPost({ user: creator })
    const topic = await createTestTopic()
    const relation = getEntityRelationMetadataOrThrow({
      subjectType: 'post',
      objectType: 'topic',
      predicate: 'category',
    })

    const enqueues = trackBulkEnqueues()
    try {
      await runEntityRelationNotificationTestTransaction(async rollback => {
        await upsertEntityRelation(creator, relation, post, [topic], {
          query: rollback,
          deferNotificationReconcile: true,
        })
        await enqueues.settle()
        expect(hasPostNotification(await readAllQueueJobs(background), post.id)).toBe(false)
      })
      await enqueues.settle()
      expect(hasPostNotification(await readAllQueueJobs(background), post.id)).toBe(false)
      expect(
        await getEntityRelations('post', post.id, 'category', 'topic', {
          viewer: ANONYMOUS_ENTITY_RELATION_VIEWER,
          readOnly: false,
        }),
      ).toEqual([])

      await runEntityRelationNotificationTestTransaction(
        async commit => {
          await upsertEntityRelation(creator, relation, post, [topic], {
            query: commit,
            deferNotificationReconcile: true,
          })
        },
        { commit: true },
      )
      await enqueues.settle()
      expect(hasPostNotification(await readAllQueueJobs(background), post.id)).toBe(true)
    } finally {
      vi.restoreAllMocks()
    }
  })
})
