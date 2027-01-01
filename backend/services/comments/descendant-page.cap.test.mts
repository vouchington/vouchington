import { createTestPost, createTestUser } from '@voucha/test-helpers'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { describe, expect, it } from 'vitest'
import { getCommentDescendantsPage } from './descendant-page.mts'
import { commentPlaceholderConfig } from './placeholder-config.mts'

describe('comment descendant per-head budget during recursion', () => {
  it('does not let a head at its per-head cap consume the shared row budget', async () => {
    const user = await createTestUser()
    const root = await createTestPost({ user })
    const reply = (parent: { id: string }) =>
      createTestPost({
        user,
        post_type: 'comment',
        parent_post_id: parent.id,
        root_post_id: root.id,
      })
    const [headA, headB] = [await reply(root), await reply(root)]
    const [a1, a2, b1] = [await reply(headA), await reply(headA), await reply(headB)]
    for (const parent of [a1, a2]) await Promise.all([reply(parent), reply(parent)])
    const b1r1 = await reply(b1)
    const restore = overrideDynamicConfigFieldsForTest(commentPlaceholderConfig, {
      descendant_max_rows: 6,
      descendant_max_children_per_head: 2,
    })
    try {
      const page = await getCommentDescendantsPage(
        null,
        { id: root.id, root_post_id: null },
        { limit: 100 },
      )
      expect(page.ids).toEqual([headA.id, a1.id, a2.id, headB.id, b1.id, b1r1.id].toSorted())
    } finally {
      restore()
    }
  })

  it('stops expanding a head once deeper replies exhaust its per-head cap', async () => {
    const user = await createTestUser()
    const root = await createTestPost({ user })
    const reply = (parent: { id: string }) =>
      createTestPost({
        user,
        post_type: 'comment',
        parent_post_id: parent.id,
        root_post_id: root.id,
      })
    const [headA, headB] = [await reply(root), await reply(root)]
    const [a1, b1] = [await reply(headA), await reply(headB)]
    const [a1r1, a1r2] = [await reply(a1), await reply(a1)]
    await reply(a1r1)
    await reply(a1r1)
    const b1r1 = await reply(b1)
    const restore = overrideDynamicConfigFieldsForTest(commentPlaceholderConfig, {
      descendant_max_rows: 6,
      descendant_max_children_per_head: 3,
    })
    try {
      const page = await getCommentDescendantsPage(
        null,
        { id: root.id, root_post_id: null },
        { limit: 100 },
      )
      expect(page.ids).toEqual(
        [headA.id, a1.id, a1r1.id, a1r2.id, headB.id, b1.id, b1r1.id].toSorted(),
      )
    } finally {
      restore()
    }
  })

  it('shares deeper-level rows across heads instead of draining one subtree first', async () => {
    const user = await createTestUser()
    const root = await createTestPost({ user })
    const reply = (parent: { id: string }) =>
      createTestPost({
        user,
        post_type: 'comment',
        parent_post_id: parent.id,
        root_post_id: root.id,
      })
    const [headA, headB, headC] = [await reply(root), await reply(root), await reply(root)]
    const [a1, b1, c1] = [await reply(headA), await reply(headB), await reply(headC)]
    const [a1r1] = [await reply(a1), await reply(a1)]
    await reply(a1r1)
    await reply(a1r1)
    const [b1r1] = [await reply(b1), await reply(b1)]
    const c1r1 = await reply(c1)
    const restore = overrideDynamicConfigFieldsForTest(commentPlaceholderConfig, {
      descendant_max_rows: 6,
      descendant_max_children_per_head: 4,
    })
    try {
      const page = await getCommentDescendantsPage(
        null,
        { id: root.id, root_post_id: null },
        { limit: 100 },
      )
      expect(page.ids).toEqual(
        [headA.id, headB.id, headC.id, a1.id, b1.id, c1.id, a1r1.id, b1r1.id, c1r1.id].toSorted(),
      )
    } finally {
      restore()
    }
  })
})
