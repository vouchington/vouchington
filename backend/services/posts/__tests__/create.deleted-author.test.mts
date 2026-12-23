import {
  deleteDuringPostCreation,
  readDeletedAuthorPosts,
} from '@voucha/test-helpers/entities/user-deletion'
import { describe, expect, it } from 'vitest'
import { createTestUser, WEB_PROVENANCE } from '@voucha/test-helpers'
import { createPost } from '../create.mts'
import { deleteUserForTest } from '@voucha/test-helpers/services/users/delete-test-support'

describe('createPost deleted author lifecycle', () => {
  it('rejects creation after the author deletion commits', async () => {
    const author = await createTestUser()
    await deleteUserForTest(author, author)

    await expect(
      createPost(author, WEB_PROVENANCE, {
        title: 'Creation blocked by a committed author deletion',
        markdown: 'This post must not be created after the author is deleted.',
        post_type: 'discussion',
      }),
    ).rejects.toMatchObject({
      status: 409,
      message: 'Author is not active',
    })
  })

  it('refuses the post when deletion commits during author admission', async () => {
    const author = await createTestUser()
    const result = await deleteDuringPostCreation(author.id, () =>
      createPost(author, WEB_PROVENANCE, {
        title: 'Deletion racing publication',
        markdown: 'This post must not survive author deletion.',
        post_type: 'discussion',
      }),
    )
    expect(await readDeletedAuthorPosts(author.id)).toEqual([
      { deleted_at: expect.any(Date), post_id: null },
    ])
    expect(result).toMatchObject({ status: 409, message: 'Author is not active' })
  })
})
