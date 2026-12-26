import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { createTestUser, deleteTestPost, insertTestPost } from '@voucha/test-helpers'
import { fillPools } from '@voucha/test-helpers/cache-fill-pools'
import { getAnonymousPostSnapshotByAnyCached } from './anonymous-snapshot.mts'

describe('getAnonymousPostSnapshotByAnyCached', () => {
  it('checks a placeholder comment for replies on the primary its snapshot came from', async () => {
    const user = await createTestUser()
    const rootId = await insertTestPost({
      title: 'Placeholder root',
      slug: `placeholder-root-${randomUUID()}`,
      createdById: user.id,
      markdown: 'Root',
    })
    const comment = (parentId: string) =>
      insertTestPost({
        title: '',
        slug: `placeholder-comment-${randomUUID()}`,
        createdById: user.id,
        markdown: 'Comment',
        postType: 'comment',
        rootId,
        parentId,
      })
    const deletedId = await comment(rootId)
    await comment(deletedId)
    await deleteTestPost(deletedId)

    let readState: string | null = null
    const pools = await fillPools('commentPlaceholderHasValidReply', async () => {
      readState = (await getAnonymousPostSnapshotByAnyCached(deletedId)).readState
    })

    expect(readState).toBe('placeholder')
    expect(pools).toEqual(['write'])
  })
})
