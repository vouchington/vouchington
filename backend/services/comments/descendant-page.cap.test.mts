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

  it('redistributes surplus slots by round robin across remaining parents', async () => {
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
    const [a1, a2, a3] = [await reply(headA), await reply(headA), await reply(headA)]
    const b1 = await reply(headB)
    const [a1_1, a2_1] = [await reply(a1), await reply(a2)]
    void a3
    const [b1_1, b1_2] = [await reply(b1), await reply(b1)]
    const [a1_1_1] = [await reply(a1_1), await reply(a1_1)]
    await Promise.all([reply(a2_1), reply(a2_1)])
    const [b1_1_1] = [await reply(b1_1), await reply(b1_1)]
    const [b1_2_1] = [await reply(b1_2), await reply(b1_2)]
    const restore = overrideDynamicConfigFieldsForTest(commentPlaceholderConfig, {
      descendant_max_rows: 11,
      descendant_max_children_per_head: 6,
    })
    try {
      const page = await getCommentDescendantsPage(
        null,
        { id: root.id, root_post_id: null },
        { limit: 100 },
      )
      expect(page.ids).toEqual(
        [
          headA.id,
          headB.id,
          a1.id,
          a2.id,
          a3.id,
          b1.id,
          a1_1.id,
          a2_1.id,
          b1_1.id,
          b1_2.id,
          a1_1_1.id,
          b1_1_1.id,
          b1_2_1.id,
        ].toSorted(),
      )
    } finally {
      restore()
    }
  })

  it('orders each level by parent frontier order instead of child id', async () => {
    const user = await createTestUser()
    const root = await createTestPost({ user })
    const reply = (parent: { id: string }) =>
      createTestPost({
        user,
        post_type: 'comment',
        parent_post_id: parent.id,
        root_post_id: root.id,
      })
    const headA = await reply(root)
    const a1 = await reply(headA)
    const a2 = await reply(headA)
    const a2Child = await reply(a2)
    const a1Child = await reply(a1)
    expect(a2Child.id < a1Child.id ? -1 : 1).toBeLessThan(0)
    const a1Grandchild = await reply(a1Child)
    await reply(a2Child)
    const restore = overrideDynamicConfigFieldsForTest(commentPlaceholderConfig, {
      descendant_max_rows: 5,
      descendant_max_children_per_head: 10,
    })
    try {
      const page = await getCommentDescendantsPage(
        null,
        { id: root.id, root_post_id: null },
        { limit: 100 },
      )
      expect(page.ids).toEqual(
        [headA.id, a1.id, a2.id, a1Child.id, a2Child.id, a1Grandchild.id].toSorted(),
      )
    } finally {
      restore()
    }
  })
})
