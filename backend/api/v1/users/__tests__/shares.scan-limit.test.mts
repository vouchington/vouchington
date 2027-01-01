import { describe, expect, it, onTestFinished } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import { createTestPost, createTestUser } from '@voucha/test-helpers'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { encodeCursor } from '@modules/pagination'
import { sharePostWithFollowers } from '@services/follower-distributions'
import { followerDistributionsWorkConfig } from '@services/follower-distributions/work-limits'
import { getPostByAny } from '@services/posts/get'
import { updatePost } from '@services/posts/update'

async function hidePosts(
  author: Awaited<ReturnType<typeof createTestUser>>,
  posts: Awaited<ReturnType<typeof createTestPost>>[],
) {
  for (const post of posts) {
    const persisted = await getPostByAny(post.id)
    await updatePost(author, persisted!, { broadcast: 'followers', privacy: 'private' })
  }
}

describe('profile shares scan limit', () => {
  it('returns a short page with has_next_page true and end_cursor at the last share read', async () => {
    onTestFinished(
      overrideDynamicConfigFieldsForTest(followerDistributionsWorkConfig, {
        shares_page_scan_limit: 3,
      }),
    )
    const [owner, author] = await Promise.all([createTestUser(), createTestUser()])
    const [oldestVisiblePost, hiddenOldPost, hiddenNewPost, newestVisiblePost] = await Promise.all([
      createTestPost({ user: author, privacy: 'public' }),
      createTestPost({ user: author, privacy: 'public' }),
      createTestPost({ user: author, privacy: 'public' }),
      createTestPost({ user: author, privacy: 'public' }),
    ])
    // Oldest -> newest: oldestVisible, hiddenOld (3rd newest), hiddenNew (2nd newest), newestVisible (1st newest)
    const oldestVisible = await sharePostWithFollowers(owner, oldestVisiblePost.id)
    const thirdNewest = await sharePostWithFollowers(owner, hiddenOldPost.id)
    await sharePostWithFollowers(owner, hiddenNewPost.id)
    const newestVisible = await sharePostWithFollowers(owner, newestVisiblePost.id)
    await hidePosts(author, [hiddenOldPost, hiddenNewPost])

    const path = `/api/v1/users/${owner.id}/shares`
    const first = await createRequest().get(path).query({ limit: 5 }).expect(200)
    expect(first.body.results.map((r: { id: string }) => r.id)).toEqual([
      newestVisible.distribution_id,
    ])
    expect(first.body.page_info).toEqual({
      has_next_page: true,
      start_cursor: encodeCursor({ id: newestVisible.distribution_id }),
      end_cursor: encodeCursor({ id: thirdNewest.distribution_id }),
    })

    const next = await createRequest()
      .get(path)
      .query({ limit: 5, after: first.body.page_info.end_cursor })
      .expect(200)
    expect(next.body.results.map((r: { id: string }) => r.id)).toEqual([
      oldestVisible.distribution_id,
    ])
    expect(next.body.page_info).toEqual({
      has_next_page: false,
      start_cursor: encodeCursor({ id: oldestVisible.distribution_id }),
      end_cursor: null,
    })
  })

  it('returns hidden shares only to the owner and advances both cursors at the scan limit', async () => {
    onTestFinished(
      overrideDynamicConfigFieldsForTest(followerDistributionsWorkConfig, {
        shares_page_scan_limit: 2,
      }),
    )
    const [owner, author] = await Promise.all([createTestUser(), createTestUser()])
    const [olderVisiblePost, hiddenOldPost, hiddenNewPost] = await Promise.all([
      createTestPost({ user: author, privacy: 'public' }),
      createTestPost({ user: author, privacy: 'public' }),
      createTestPost({ user: author, privacy: 'public' }),
    ])
    const olderVisible = await sharePostWithFollowers(owner, olderVisiblePost.id)
    const secondNewest = await sharePostWithFollowers(owner, hiddenOldPost.id)
    const newest = await sharePostWithFollowers(owner, hiddenNewPost.id)
    await hidePosts(author, [hiddenOldPost, hiddenNewPost])

    const path = `/api/v1/users/${owner.id}/shares`
    const first = await createRequest().get(path).query({ limit: 5 }).expect(200)
    expect(first.body.results).toEqual([])
    expect(first.body.page_info).toEqual({
      has_next_page: true,
      start_cursor: null,
      end_cursor: encodeCursor({ id: secondNewest.distribution_id }),
    })

    const mine = createRequest()
    await mine.authenticateAs(owner)
    const ownerPage = await mine.get(path).query({ limit: 5 }).expect(200)
    expect(ownerPage.body.results).toEqual([
      { id: newest.distribution_id, shared_at: expect.any(String), note: null, unavailable: true },
      {
        id: secondNewest.distribution_id,
        shared_at: expect.any(String),
        note: null,
        unavailable: true,
      },
    ])
    expect(ownerPage.body.page_info).toEqual({
      has_next_page: true,
      start_cursor: encodeCursor({ id: newest.distribution_id }),
      end_cursor: first.body.page_info.end_cursor,
    })

    const next = await createRequest()
      .get(path)
      .query({ limit: 5, after: first.body.page_info.end_cursor })
      .expect(200)
    expect(next.body.results.map((r: { id: string }) => r.id)).toEqual([
      olderVisible.distribution_id,
    ])
    expect(next.body.page_info.has_next_page).toBe(false)
    expect(next.body.page_info.end_cursor).toBeNull()
  })

  it('walks to the end across the scan limit without skipping or repeating shares', async () => {
    onTestFinished(
      overrideDynamicConfigFieldsForTest(followerDistributionsWorkConfig, {
        shares_page_scan_limit: 2,
      }),
    )
    const [owner, author] = await Promise.all([createTestUser(), createTestUser()])
    const posts = await Promise.all(
      Array.from({ length: 7 }, () => createTestPost({ user: author, privacy: 'public' })),
    )
    // Pattern from oldest to newest: V, H, H, V, H, V, H
    const hiddenIndices = new Set([1, 2, 4, 6])
    const expectedVisibleIds: string[] = []
    for (let i = 0; i < posts.length; i++) {
      const share = await sharePostWithFollowers(owner, posts[i]!.id)
      if (!hiddenIndices.has(i)) expectedVisibleIds.unshift(share.distribution_id)
    }
    await hidePosts(
      author,
      posts.filter((_, i) => hiddenIndices.has(i)),
    )

    const path = `/api/v1/users/${owner.id}/shares`
    const collected: string[] = []
    let after: string | undefined
    let pages = 0
    let lastPageInfo: { has_next_page: boolean; end_cursor: string | null } | undefined
    while (true) {
      pages += 1
      expect(pages).toBeLessThanOrEqual(5)
      const query = after ? { limit: 5, after } : { limit: 5 }
      const response = await createRequest().get(path).query(query).expect(200)
      collected.push(...response.body.results.map((r: { id: string }) => r.id))
      lastPageInfo = response.body.page_info
      if (!response.body.page_info.has_next_page) break
      expect(response.body.page_info.end_cursor).toBeTruthy()
      after = response.body.page_info.end_cursor
    }
    expect(lastPageInfo).toMatchObject({ has_next_page: false, end_cursor: null })
    expect(collected).toEqual(expectedVisibleIds)
  })

  it('returns has_next_page false when share count equals the limit with nothing older', async () => {
    onTestFinished(
      overrideDynamicConfigFieldsForTest(followerDistributionsWorkConfig, {
        shares_page_scan_limit: 2,
      }),
    )
    const [hiddenOnlyOwner, mixedOwner, author] = await Promise.all([
      createTestUser(),
      createTestUser(),
      createTestUser(),
    ])
    const [hiddenA, hiddenB, hiddenC, visiblePost] = await Promise.all([
      createTestPost({ user: author, privacy: 'public' }),
      createTestPost({ user: author, privacy: 'public' }),
      createTestPost({ user: author, privacy: 'public' }),
      createTestPost({ user: author, privacy: 'public' }),
    ])
    await sharePostWithFollowers(hiddenOnlyOwner, hiddenA.id)
    await sharePostWithFollowers(hiddenOnlyOwner, hiddenB.id)
    const mixedVisible = await sharePostWithFollowers(mixedOwner, visiblePost.id)
    await sharePostWithFollowers(mixedOwner, hiddenC.id)
    await hidePosts(author, [hiddenA, hiddenB, hiddenC])

    const hiddenOnlyPage = await createRequest()
      .get(`/api/v1/users/${hiddenOnlyOwner.id}/shares`)
      .query({ limit: 5 })
      .expect(200)
    expect(hiddenOnlyPage.body.results).toEqual([])
    expect(hiddenOnlyPage.body.page_info).toEqual({
      has_next_page: false,
      start_cursor: null,
      end_cursor: null,
    })

    const mixedPage = await createRequest()
      .get(`/api/v1/users/${mixedOwner.id}/shares`)
      .query({ limit: 5 })
      .expect(200)
    expect(mixedPage.body.results.map((r: { id: string }) => r.id)).toEqual([
      mixedVisible.distribution_id,
    ])
    expect(mixedPage.body.page_info).toEqual({
      has_next_page: false,
      start_cursor: encodeCursor({ id: mixedVisible.distribution_id }),
      end_cursor: null,
    })
  })

  it('keeps the cursor at the last visible share on a normal full page', async () => {
    onTestFinished(
      overrideDynamicConfigFieldsForTest(followerDistributionsWorkConfig, {
        shares_page_scan_limit: 3,
      }),
    )
    const [owner, author] = await Promise.all([createTestUser(), createTestUser()])
    const [p1, p2, p3] = await Promise.all([
      createTestPost({ user: author, privacy: 'public' }),
      createTestPost({ user: author, privacy: 'public' }),
      createTestPost({ user: author, privacy: 'public' }),
    ])
    const s1 = await sharePostWithFollowers(owner, p1.id)
    const s2 = await sharePostWithFollowers(owner, p2.id)
    const s3 = await sharePostWithFollowers(owner, p3.id)

    const path = `/api/v1/users/${owner.id}/shares`
    const first = await createRequest().get(path).query({ limit: 2 }).expect(200)
    expect(first.body.results.map((r: { id: string }) => r.id)).toEqual([
      s3.distribution_id,
      s2.distribution_id,
    ])
    expect(first.body.page_info).toEqual({
      has_next_page: true,
      start_cursor: encodeCursor({ id: s3.distribution_id }),
      end_cursor: encodeCursor({ id: s2.distribution_id }),
    })

    const next = await createRequest()
      .get(path)
      .query({ limit: 2, after: first.body.page_info.end_cursor })
      .expect(200)
    expect(next.body.results.map((r: { id: string }) => r.id)).toEqual([s1.distribution_id])
    expect(next.body.page_info.has_next_page).toBe(false)
    expect(next.body.page_info.end_cursor).toBeNull()
  })
})
