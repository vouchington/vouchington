import { describe, expect, it } from 'vitest'
import { createTestUser, insertTestPost } from '@voucha/test-helpers'
import { createRequest } from '@voucha/test-helpers/api/server'
import { ensureValkeyCached } from '@voucha/test-helpers/valkey-cache-fill'
import { caches } from '@services/entity-cache/caches'
import { updateProfileMarkdown } from '@services/my/profile'
import { deleteUserForTest } from '@voucha/test-helpers/services/users/delete-test-support'
import { getPrivateUserByAny } from '@services/users/get'
import { getUserPublicByAnyCachedBatch } from '@services/users/get-public-cached'

/** An eviction leaves a marker that refuses refills for a while; drop it to cache again. */
async function primeRead(cache: { prefix: string }, key: string, read: () => Promise<unknown>) {
  await caches.users_private.getClient().del([`cache:${cache.prefix}:invalidation:{${key}}`])
  await ensureValkeyCached(cache as typeof caches.users_public, key, read)
}

describe('GET /api/v1/posts/:idOrSlug author bio', () => {
  async function seedAuthoredPost() {
    const author = await createTestUser()
    await updateProfileMarkdown(author.id, 'First bio')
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

  const primeAuthor = (authorId: string) =>
    primeRead(caches.users_public, authorId, () => getUserPublicByAnyCachedBatch([authorId]))

  it('shows an edited bio on the next read', async () => {
    const { author, postId } = await seedAuthoredPost()
    await primeAuthor(author.id)
    expect(await bioHtml(postId)).toContain('First bio')

    await updateProfileMarkdown(author.id, 'Second bio')

    expect(await bioHtml(postId)).toContain('Second bio')
  })

  it('drops a deleted account from the entry the bio is read from', async () => {
    const { author } = await seedAuthoredPost()
    const cachedBio = async () => (await getUserPublicByAnyCachedBatch([author.id]))[0]?.markdown
    await primeAuthor(author.id)
    expect(await cachedBio()).toBe('First bio')

    const account = await getPrivateUserByAny(author.id, { readOnly: false })
    await deleteUserForTest(account!, account!)

    expect(await cachedBio()).toBeUndefined()
  })
})
