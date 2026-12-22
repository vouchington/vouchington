import { randomUUID } from 'node:crypto'
import { describe, expect, it, onTestFinished } from 'vitest'
import {
  createTestPost,
  createTestUser,
  insertTestPost,
  overrideDynamicConfigFieldsForTest,
} from '@voucha/test-helpers'
import { executeTestPublicationChain } from '@voucha/test-helpers/publication-effect-chain'
import { captureAddedPublicationEffectsForScope } from '@voucha/test-helpers/publication-effect-jobs'
import { caches } from '@services/entity-cache/caches'
import { postPublicationWorkConfig } from '@services/post-publication/work-limits'
import { deletePost } from '@services/posts/delete'
import { updatePost } from '@services/posts/update'
import { getUserMetricsByAnyCached } from '../../../services/entity-fetch/metrics.mts'
import { getOwnerProfileMetricsCached } from '../../../services/entity-fetch/metrics-owner-cache.mts'
import { processApplyPostPublicationEffects } from './direct-effects.mts'

describe('cached commenter totals', () => {
  it.each(['restrict', 'delete'])(
    '%s root updates direct and nested comment totals',
    async action => {
      const author = await createTestUser()
      const stranger = await createTestUser()
      const commenters = [await createTestUser(), await createTestUser()]
      const root = await createTestPost({ user: author, post_type: 'discussion' })
      let parentId = root.id
      for (const user of commenters) {
        parentId = await insertTestPost({
          createdById: user.id,
          rootId: root.id,
          parentId,
          postType: 'comment',
          title: 'Reply',
          markdown: 'Reply',
          slug: randomUUID(),
        })
      }

      async function totals() {
        return Promise.all(
          commenters.map(async user => ({
            anonymous: (await getUserMetricsByAnyCached(user.id))?.count.comments,
            stranger: (await getUserMetricsByAnyCached(user.id, stranger))?.count.comments,
            owner: (await getOwnerProfileMetricsCached(user))?.count.comments,
          })),
        )
      }

      expect(await totals()).toEqual(
        commenters.map(() => ({ anonymous: 1, stranger: 1, owner: 1 })),
      )
      for (const user of commenters) {
        expect(await caches.user_metrics.get(user.id)).not.toBeNull()
        expect(await caches.user_metrics_owner.get(user.id)).not.toBeNull()
      }

      onTestFinished(
        overrideDynamicConfigFieldsForTest(postPublicationWorkConfig, { capture_batch_size: 1 }),
      )
      const jobs = await captureAddedPublicationEffectsForScope(root.id, () =>
        action === 'delete'
          ? deletePost(author, root)
          : updatePost(author, root, { broadcast: 'followers', privacy: 'private' }),
      )
      for (const job of jobs)
        await executeTestPublicationChain(job, processApplyPostPublicationEffects)

      expect(await totals()).toEqual(
        commenters.map(() => ({ anonymous: 0, stranger: 0, owner: 0 })),
      )
    },
  )
})
