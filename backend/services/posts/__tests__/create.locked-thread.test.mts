import { describe, it, expect, beforeAll } from 'vitest'
import { createPost, preparePostWithCommunityReviews } from '../create.mts'
import { lockPost, unlockPost } from '../lock.mts'
import { withCapturedTestQueries } from '@voucha/test-helpers/query-capture'
import {
  createTestUser,
  createRandomString,
  insertTestPost,
  WEB_PROVENANCE,
} from '@voucha/test-helpers'
import type { PrivateUser } from '@services/users/types'

describe('create: locked thread enforcement', () => {
  let creator: PrivateUser
  let commenter: PrivateUser

  beforeAll(async () => {
    creator = await createTestUser()
    commenter = await createTestUser()
  })

  function makeSlug() {
    return `locked-thread-${createRandomString(8)}`
  }

  it('rejects direct reply when root post is locked', async () => {
    const root = await createPost(creator, WEB_PROVENANCE, {
      title: 'Locked root post',
      markdown: 'root content',
      post_type: 'discussion',
      broadcast: 'everyone',
      privacy: 'public',
    })

    await lockPost(root.id, creator.id)

    await expect(
      createPost(commenter, WEB_PROVENANCE, {
        markdown: 'blocked reply',
        post_type: 'comment',
        parent_post_id: root.id,
      }),
    ).rejects.toMatchObject({
      status: 403,
      message: 'This thread is locked',
      code: 'POST_THREAD_LOCKED',
    })
  })

  it('rejects a locked root and checks nested reply eligibility in one read after unlock', async () => {
    const root = await createPost(creator, WEB_PROVENANCE, {
      title: 'Root for nested lock test',
      markdown: 'root content',
      post_type: 'discussion',
      broadcast: 'everyone',
      privacy: 'public',
    })

    // insert a direct comment (bypass createPost to avoid the lock check running again)
    const commentId = await insertTestPost({
      title: '',
      slug: makeSlug(),
      createdById: commenter.id,
      markdown: 'first reply',
      postType: 'comment',
      rootId: root.id,
      parentId: root.id,
    })

    await lockPost(root.id, creator.id)

    await expect(
      createPost(commenter, WEB_PROVENANCE, {
        markdown: 'nested blocked reply',
        post_type: 'comment',
        parent_post_id: commentId,
      }),
    ).rejects.toMatchObject({
      status: 403,
      message: 'This thread is locked',
      code: 'POST_THREAD_LOCKED',
    })
    await unlockPost(root.id, creator.id)
    // Finalization can run the post-created listener inline in tests. Its
    // independent read of the committed post is outside the admission query.
    const { result: prepared, queries } = await withCapturedTestQueries(() =>
      preparePostWithCommunityReviews(creator, WEB_PROVENANCE, {
        markdown: 'Thanks for replying',
        post_type: 'comment',
        parent_post_id: commentId,
      }),
    )
    const { post } = await prepared.finalize()
    expect(post).toMatchObject({ root_post_id: root.id, parent_post_id: commentId })
    const reads = queries.filter(
      q => q.text.includes('/* getPostByAny */') || q.text.includes('/* resolveCommentScope'),
    )
    expect(reads).toHaveLength(2)
    expect(reads[0]!.values).toContain(commentId)
    expect(reads[1]!.values).toEqual([post.id])
  })

  it('uses the delegated anonymous root without a second scope read and honors its lock', async () => {
    const rootId = await insertTestPost({
      title: 'Anonymous question',
      slug: makeSlug(),
      createdById: creator.id,
      markdown: 'Can anyone help?',
      isAnonymous: true,
    })
    const reply = () =>
      preparePostWithCommunityReviews(
        commenter,
        WEB_PROVENANCE,
        { post_type: 'comment', parent_post_id: rootId, markdown: 'Yes, I can help.' },
        null,
        { delegated: true },
      )
    const { result: prepared, queries } = await withCapturedTestQueries(reply)
    const { post } = await prepared.finalize()
    expect(post).toMatchObject({ root_post_id: rootId, parent_post_id: rootId })
    expect(queries.filter(q => q.text.includes('/* resolveCommentScope'))).toHaveLength(0)

    await lockPost(rootId, creator.id)
    await expect(reply()).rejects.toMatchObject({ status: 403, code: 'POST_THREAD_LOCKED' })
  })

  it('rejects reply when the immediate parent comment is locked', async () => {
    const root = await createPost(creator, WEB_PROVENANCE, {
      title: 'Root for parent comment lock test',
      markdown: 'root content',
      post_type: 'discussion',
      broadcast: 'everyone',
      privacy: 'public',
    })

    const commentId = await insertTestPost({
      title: '',
      slug: makeSlug(),
      createdById: commenter.id,
      markdown: 'locked comment',
      postType: 'comment',
      rootId: root.id,
      parentId: root.id,
    })

    await lockPost(commentId, creator.id)

    await expect(
      createPost(commenter, WEB_PROVENANCE, {
        markdown: 'blocked nested reply',
        post_type: 'comment',
        parent_post_id: commentId,
      }),
    ).rejects.toMatchObject({
      status: 403,
      message: 'This thread is locked',
      code: 'POST_THREAD_LOCKED',
    })
  })

  // Document intentional scope limitation: locking a non-root comment only blocks
  // direct replies to that comment. Descendants deeper in the subtree (under an
  // unlocked child of the locked comment) can still receive replies unless the root
  // is also locked. This is intentional — no ancestor walk.
  it('allows reply to a child of a locked intermediate comment (scope limitation)', async () => {
    const root = await createPost(creator, WEB_PROVENANCE, {
      title: 'Root for scope-limitation test',
      markdown: 'root content',
      post_type: 'discussion',
      broadcast: 'everyone',
      privacy: 'public',
    })

    const lockedCommentId = await insertTestPost({
      title: '',
      slug: makeSlug(),
      createdById: commenter.id,
      markdown: 'locked intermediate comment',
      postType: 'comment',
      rootId: root.id,
      parentId: root.id,
    })

    const unlockedChildId = await insertTestPost({
      title: '',
      slug: makeSlug(),
      createdById: commenter.id,
      markdown: 'unlocked child of locked comment',
      postType: 'comment',
      rootId: root.id,
      parentId: lockedCommentId,
    })

    await lockPost(lockedCommentId, creator.id)

    await expect(
      createPost(commenter, WEB_PROVENANCE, {
        markdown: 'blocked direct reply',
        post_type: 'comment',
        parent_post_id: lockedCommentId,
      }),
    ).rejects.toMatchObject({ status: 403, code: 'POST_THREAD_LOCKED' })

    // Replying to the unlocked child (grandchild of root) succeeds: parent is
    // unlocked and root is unlocked — intermediate ancestor not checked.
    await expect(
      createPost(commenter, WEB_PROVENANCE, {
        markdown: 'allowed grandchild reply',
        post_type: 'comment',
        parent_post_id: unlockedChildId,
      }),
    ).resolves.toBeDefined()
  })

  it('allows reply to unlocked thread', async () => {
    const root = await createPost(creator, WEB_PROVENANCE, {
      title: 'Unlocked root post',
      markdown: 'root content',
      post_type: 'discussion',
      broadcast: 'everyone',
      privacy: 'public',
    })

    await expect(
      createPost(commenter, WEB_PROVENANCE, {
        markdown: 'allowed reply',
        post_type: 'comment',
        parent_post_id: root.id,
      }),
    ).resolves.toBeDefined()
  })
})
