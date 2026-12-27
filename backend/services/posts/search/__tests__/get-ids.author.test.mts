import { describe, expect, it } from 'vitest'
import {
  insertEntityRelation,
  createTestPost,
  createTestUser,
  createRandomString,
} from '@voucha/test-helpers'
import { getPostIds } from '../get-ids.mts'

describe('single-author post search', () => {
  it('shows a muted author only on direct reads and keeps blocks viewer-specific', async () => {
    const [author, viewer, other] = await Promise.all([
      createTestUser(),
      createTestUser(),
      createTestUser(),
    ])
    const title = `discussion${createRandomString(12)}`
    const post = await createTestPost({ user: author, title, post_type: 'discussion' })
    const byAuthor = { user_id: author.id, limit: 10, time_range: 'all' } as const
    const read = async (user: typeof viewer, direct = true) => {
      const page = await getPostIds(user, {
        ...(direct ? byAuthor : { text_search_query: title, limit: 10 }),
        exclude_for_user_id: user.id,
      })
      return page.results.map(row => row.id)
    }

    await insertEntityRelation('relation__user__mute__user', viewer.id, author.id)
    expect(await read(viewer)).toContain(post.id)
    expect(await read(other, false)).toContain(post.id)
    expect(await read(viewer, false)).not.toContain(post.id)
    await insertEntityRelation('relation__user__block__user', viewer.id, author.id)
    expect(await read(viewer)).not.toContain(post.id)
    expect(await read(other)).toContain(post.id)
    expect((await getPostIds(undefined, byAuthor)).results.map(row => row.id)).toContain(post.id)
  })
})
