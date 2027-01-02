import { describe, expect, it, onTestFinished } from 'vitest'
import {
  createTestUser,
  insertEntityRelation,
  insertTestPost,
  updatePostUpdatedAt,
} from '@voucha/test-helpers'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { profileCountConfig } from '@services/users/profile-count-cap'
import { getPostMetricsByAnyBatch } from './metrics-batch.mts'

async function capAtTwo(): Promise<void> {
  await profileCountConfig.waitForInitialization()
  onTestFinished(overrideDynamicConfigFieldsForTest(profileCountConfig, { count_cap: 2 }))
}

/** Comment ids follow `minute`, so a higher minute sorts after a lower one in the counted window. */
async function insertThread(createdById: string) {
  const random = Math.random().toString(36).slice(2, 15)
  const at = (minute: number) => new Date(Date.UTC(2026, 1, 1, 0, minute))
  const insert = async (
    minute: number,
    overrides: Partial<Parameters<typeof insertTestPost>[0]> = {},
  ) => {
    const id = await insertTestPost({
      title: overrides.postType === 'comment' ? '' : `Capped metrics ${random}`,
      slug: `capped-metrics-${random}-${minute}`,
      createdById,
      markdown: 'Body',
      createdAt: at(minute),
      ...overrides,
    })
    await updatePostUpdatedAt(id, at(minute))
    return id
  }
  const rootId = await insert(0)
  const comment = (
    minute: number,
    parentId = rootId,
    overrides: Partial<Parameters<typeof insertTestPost>[0]> = {},
  ) => insert(minute, { postType: 'comment', rootId, parentId, ...overrides })
  return { rootId, comment, at }
}

describe('metrics-batch capped counts', () => {
  it('counts comments exactly at the cap and reports more only one past it', async () => {
    const user = await createTestUser()
    if (!user) throw new Error('Failed to create user')
    const [atCap, overCap] = await Promise.all([insertThread(user.id), insertThread(user.id)])
    await Promise.all([atCap.comment(1), atCap.comment(2)])
    await Promise.all([overCap.comment(1), overCap.comment(2), overCap.comment(3)])
    await capAtTwo()

    const [exact, capped] = await getPostMetricsByAnyBatch([atCap.rootId, overCap.rootId])

    expect(exact?.count).toEqual({ descendants: 2, children: 2 })
    expect(exact?.count_capped).toEqual({ descendants: false, children: false })
    expect(exact?.updated_at).toEqual(atCap.at(2))
    expect(capped?.count).toEqual({ descendants: 2, children: 2 })
    expect(capped?.count_capped).toEqual({ descendants: true, children: true })
    expect(capped?.updated_at).toEqual(overCap.at(3))
  })

  it('caps descendants and direct replies separately', async () => {
    const user = await createTestUser()
    if (!user) throw new Error('Failed to create user')
    const nested = await insertThread(user.id)
    const childId = await nested.comment(1)
    await Promise.all([nested.comment(2, childId), nested.comment(3, childId)])
    const flat = await insertThread(user.id)
    const parentId = await flat.comment(1)
    await Promise.all([
      flat.comment(2, parentId),
      flat.comment(3, parentId),
      flat.comment(4, parentId),
    ])
    await capAtTwo()

    const [root, reply] = await getPostMetricsByAnyBatch([nested.rootId, parentId])

    expect(root?.count).toEqual({ descendants: 2, children: 1 })
    expect(root?.count_capped).toEqual({ descendants: true, children: false })
    expect(root?.updated_at).toEqual(nested.at(3))
    expect(reply?.count).toEqual({ descendants: 0, children: 2 })
    expect(reply?.count_capped).toEqual({ descendants: false, children: true })
    expect(reply?.updated_at).toEqual(flat.at(4))
  })

  it('counts only visible replies toward the cap, for a post and for a comment', async () => {
    const user = await createTestUser()
    if (!user) throw new Error('Failed to create user')
    const threadWithHidden = async (visible: number, underComment: boolean) => {
      const thread = await insertThread(user.id)
      const targetId = underComment ? await thread.comment(1) : thread.rootId
      await Promise.all(Array.from({ length: visible }, (_, i) => thread.comment(2 + i, targetId)))
      // Newer than every visible reply, so a newest-first read meets them first.
      await Promise.all([
        thread.comment(8, targetId, { clearanceStatus: 'pending' }),
        thread.comment(9, targetId, { clearanceStatus: 'rejected' }),
      ])
      return targetId
    }
    const ids = await Promise.all([
      threadWithHidden(3, false),
      threadWithHidden(2, false),
      threadWithHidden(3, true),
      threadWithHidden(2, true),
    ])
    await capAtTwo()

    const [overRoot, atRoot, overReply, atReply] = await getPostMetricsByAnyBatch(ids)

    for (const metrics of [overRoot, atRoot, overReply, atReply]) {
      expect(metrics?.count.children).toBe(2)
    }
    expect(overRoot?.count_capped).toEqual({ descendants: true, children: true })
    expect(atRoot?.count_capped).toEqual({ descendants: false, children: false })
    expect(atRoot?.count.descendants).toBe(2)
    expect(overReply?.count_capped.children).toBe(true)
    expect(atReply?.count_capped.children).toBe(false)
  })

  it('moves updated_at in a capped thread for a new reply but not an edit past the window', async () => {
    const user = await createTestUser()
    if (!user) throw new Error('Failed to create user')
    const thread = await insertThread(user.id)
    const oldest = await thread.comment(1)
    await Promise.all([thread.comment(2), thread.comment(3), thread.comment(4)])
    await capAtTwo()

    await updatePostUpdatedAt(oldest, thread.at(9))
    const [edited] = await getPostMetricsByAnyBatch([thread.rootId])
    await thread.comment(10)
    const [replied] = await getPostMetricsByAnyBatch([thread.rootId])

    expect(edited?.updated_at).toEqual(thread.at(4))
    expect(replied?.updated_at).toEqual(thread.at(10))
  })

  it('counts direct replies the same from the descendant window and from their own read', async () => {
    const user = await createTestUser()
    if (!user) throw new Error('Failed to create user')
    const thread = await insertThread(user.id)
    const parentId = await thread.comment(1)
    await Promise.all([
      thread.comment(2),
      thread.comment(3, thread.rootId, { clearanceStatus: 'pending' }),
      thread.comment(4, parentId),
      thread.comment(5, parentId),
      thread.comment(6, parentId),
    ])

    const [fromWindow] = await getPostMetricsByAnyBatch([thread.rootId])
    // A cap of 4 gives a five-row window, which the five visible comments fill, so replies are read on their own.
    await profileCountConfig.waitForInitialization()
    onTestFinished(overrideDynamicConfigFieldsForTest(profileCountConfig, { count_cap: 4 }))
    const [fromReplyRead] = await getPostMetricsByAnyBatch([thread.rootId])

    expect(fromReplyRead?.count_capped).toEqual({ descendants: true, children: false })
    expect(fromWindow?.count.children).toBe(2)
    expect(fromReplyRead?.count.children).toBe(fromWindow?.count.children)
  })

  it('caps follow and save counts separately for each post', async () => {
    const owner = await createTestUser()
    const users = await Promise.all([createTestUser(), createTestUser(), createTestUser()])
    const [first, second, third] = users
    if (!owner || !first || !second || !third) throw new Error('Failed to create users')
    const [one, two] = await Promise.all([insertThread(owner.id), insertThread(owner.id)])
    await Promise.all([
      ...[first, second].flatMap(user => [
        insertEntityRelation('relation__user__follow__post', user.id, one.rootId),
        insertEntityRelation('relation__user__save__post', user.id, two.rootId),
      ]),
      ...[first, second, third].flatMap(user => [
        insertEntityRelation('relation__user__follow__post', user.id, two.rootId),
        insertEntityRelation('relation__user__save__post', user.id, one.rootId),
      ]),
    ])
    await capAtTwo()

    const [oneMetrics, twoMetrics] = await getPostMetricsByAnyBatch([one.rootId, two.rootId])

    expect(oneMetrics?.bookmarks).toEqual({ follow: 2, save: 2 })
    expect(oneMetrics?.bookmarks_capped).toEqual({ follow: false, save: true })
    expect(twoMetrics?.bookmarks).toEqual({ follow: 2, save: 2 })
    expect(twoMetrics?.bookmarks_capped).toEqual({ follow: true, save: false })
  })
})
