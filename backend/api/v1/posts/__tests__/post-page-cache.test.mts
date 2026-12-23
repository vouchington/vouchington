import { describe, expect, it } from 'vitest'
import { createTestUser, insertTestPost } from '@voucha/test-helpers'
import { createRequest } from '@voucha/test-helpers/api/server'
import { withEntityListenerCompletion } from '@voucha/test-helpers/entity-listener-completion'
import { expectValkeyEviction } from '@voucha/test-helpers/valkey-cache-eviction'
import { caches } from '@services/entity-cache/caches'
import { updateProfileMarkdown } from '@services/my/profile'
import { deleteUserForTest } from '@voucha/test-helpers/services/users/delete-test-support'
import { getPrivateUserByAny } from '@services/users/get'
import { getUserPublicByAnyCachedBatch } from '@services/users/get-public-cached'

describe('GET /api/v1/posts/:idOrSlug author bio', () => {
  async function seedAuthoredPost() {
    const author = await createTestUser()
    // The write also queues a listener job that evicts the author. Finish it here, or it can land
    // during a later write and stand in for that write's own eviction.
    await withEntityListenerCompletion(
      [{ jobName: 'processUserUpdated', entityId: author.id }],
      () => updateProfileMarkdown(author.id, 'First bio'),
    )
    const slug = `bio-${author.id}`
    const postId = await insertTestPost({
      title: 'Bio post',
      slug,
      createdById: author.id,
      markdown: 'Body',
    })
    return { author, postId }
  }

  async function bioHtml(postId: string): Promise<string | undefined> {
    const response = await createRequest().get(`/api/v1/posts/${postId}`).expect(200)
    return response.body.author_aside?.about_html
  }

  it('shows an edited bio on the next read', async () => {
    const { author, postId } = await seedAuthoredPost()
    expect(await bioHtml(postId)).toContain('First bio')

    await expectValkeyEviction(caches.users_public, author.id, () =>
      updateProfileMarkdown(author.id, 'Second bio'),
    )

    expect(await bioHtml(postId)).toContain('Second bio')
  })

  it('drops a deleted account from the entry the bio is read from', async () => {
    const { author } = await seedAuthoredPost()
    const cachedBio = async () => (await getUserPublicByAnyCachedBatch([author.id]))[0]?.markdown
    expect(await cachedBio()).toBe('First bio')

    const account = await getPrivateUserByAny(author.id, { readOnly: false })
    await expectValkeyEviction(caches.users_public, author.id, () =>
      deleteUserForTest(account!, account!),
    )

    expect(await cachedBio()).toBeUndefined()
  })
})
