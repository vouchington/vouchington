import {
  beginTransaction,
  createTestTopic,
  createTestUser,
  insertTestExperience,
} from '@voucha/test-helpers'
import { settleTopicMergeOperationForTest } from '@voucha/test-helpers/merge-topics'
import { getPostExperienceTopicIdsForTest } from '@voucha/test-helpers/post-experience-topics'
import { getTestPostgresBackendProcessId } from '@voucha/test-helpers/postgres-lock-wait'
import { withTestOwnedPostgresWait } from '@voucha/test-helpers/postgres-client-lock-observer'
import { describe, expect, it } from 'vitest'
import { insertPostExperienceTopics } from '../posts/experience-topics.mts'
import { getTopicByAny } from './get.mts'
import { createTopicMergeOperation } from './merge-operations.mts'

describe('topic merge admission with an in-flight tag', () => {
  it('moves a tag inserted before admission and committed while admission waits', async () => {
    const admin = await createTestUser({ administrator: true })
    const [sourceRow, destinationRow] = await Promise.all([
      createTestTopic({ user: admin }),
      createTestTopic({ user: admin }),
    ])
    const [source, destination] = await Promise.all([
      getTopicByAny(sourceRow.id),
      getTopicByAny(destinationRow.id),
    ])
    const suffix = crypto.randomUUID()
    const postId = await insertTestExperience({
      title: `In-flight tag ${suffix}`,
      slug: `in-flight-tag-${suffix}`,
      createdById: admin.id,
    })

    await using writer = await beginTransaction()
    await insertPostExperienceTopics(postId, [sourceRow.id], { query: writer })
    const holderProcessId = await getTestPostgresBackendProcessId(writer)
    let committed: Promise<void> | undefined
    const commitTag = () => (committed ??= writer.commit())

    await withTestOwnedPostgresWait(
      {
        holderProcessId,
        pool: 'write',
        lock: { kind: 'transaction' },
        queryMarker: 'topics',
        releaseHolder: commitTag,
      },
      async waitForLock => {
        const merge = (async () => {
          const operation = await createTopicMergeOperation(admin, source!, destination!)
          return settleTopicMergeOperationForTest(admin, sourceRow.id, operation.id)
        })()
        await waitForLock(merge)
        await commitTag()
        await merge
      },
    )
    await expect(getPostExperienceTopicIdsForTest(postId)).resolves.toEqual([destinationRow.id])
  })
})
