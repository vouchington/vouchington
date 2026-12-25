import { beforeAll, describe, expect, it } from 'vitest'
import { beginTransaction } from '@data-stores/psql'
import { readCommunityModerationInput } from '@services/communities/publications/moderation-run'
import type { PrivateUser } from '@services/users/types'
import {
  createTestUrlWithHostname,
  createTestUser,
  insertTestCommunity,
  WEB_PROVENANCE,
} from '@voucha/test-helpers'
import { insertTestCommunityPostReview } from '@voucha/test-helpers/entities/community-post-reviews'
import type { CreatePostInput } from '../types.mts'
import { insertPost } from './insert-post.mts'

describe('insertPost preloaded community moderation input', () => {
  let author: PrivateUser
  let communityId: string

  beforeAll(async () => {
    author = await createTestUser()
    communityId = (await insertTestCommunity({ createdById: author.id })).id
  })

  it.each<[string, CreatePostInput]>([
    ['a title alone', { post_type: 'discussion', title: 'Only a title' }],
    ['markdown alone', { post_type: 'discussion', title: '', markdown: 'Only markdown' }],
    ['a link', { post_type: 'link', title: 'A link title' }],
  ])('matches the stored read for %s', async (_name, input) => {
    const postType = input.post_type!
    const updates =
      postType === 'link' ? { ...input, url_id: await createTestUrlWithHostname() } : input
    await using query = await beginTransaction()
    const { post, moderationInput } = await insertPost({
      creator: author,
      provenance: WEB_PROVENANCE,
      defaults: { broadcast: 'everyone', isAnonymous: false, postType, privacy: 'public' },
      isAdminCreator: false,
      options: { query },
      scope: { communityId, parentId: null, rootId: null },
      updates,
    })
    // insertPost leaves the review to the creation side effects.
    await insertTestCommunityPostReview({ communityId, postId: post.id }, { query })

    const stored = await readCommunityModerationInput(query, { postId: post.id })

    expect(stored).not.toBeNull()
    expect(moderationInput).toEqual(stored)
  })
})
