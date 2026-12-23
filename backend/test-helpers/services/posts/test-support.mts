import { approvePublication } from '../../../services/communities/publications/moderate.mts'
import type { PrivateUser } from '@voucha/types/entities/user'
import type { PostBroadcast, PostPrivacy, PostType } from '@voucha/types/entities/post'
import { createPost } from '../../../services/posts/create.mts'
import type { Post, CreatePostInput } from '../../../services/posts/types.mts'
import {
  WEB_PROVENANCE,
  createRandomString,
  insertTestCommunity,
  insertTestCommunityMember,
  createTestUser,
  approveTestPost,
  setTestPostClearanceStatus,
  getTestPostReviewVersion,
} from '@voucha/test-helpers'

export type CreateTestPostOptions = {
  user?: Readonly<PrivateUser> | null
  title?: string
  slug?: string
  description?: string
  markdown?: string
  post_type?: PostType
  root_post_id?: string
  parent_post_id?: string
  url_id?: string
  url?: string
  broadcast?: PostBroadcast
  privacy?: PostPrivacy
  community_id?: string
  is_anonymous?: boolean
  experience_template_key?: string
  structured_data?: unknown
}

/**
 * Real, full-behavior test-post fixture: goes through the actual `createPost` write
 * path (community/comment authorization, moderation/spam/community-review side
 * effects, entity-listener enqueues). Reserved for fixtures that assert on those
 * side effects; consumers that only need a row should use the raw
 * `createTestPost`/`insertTestPost` helpers in `@voucha/test-helpers` instead, which
 * do not carry this package as a dependency.
 */
export async function createTestPost(options: CreateTestPostOptions = {}) {
  // null-default-ok: createTestPost treats null user as "create a default user".
  const user = options.user || (await createTestUser())
  if (!user) throw new Error('Failed to create test post creator')

  const random = createRandomString(10)
  const post = await createPost(user, WEB_PROVENANCE, {
    title: options.title || `Test Post ${random}`,
    slug: options.slug || `test-post-${random}`,
    markdown: options.markdown || options.description || `Test post description ${random}`,
    post_type: options.post_type || 'discussion',
    root_post_id: options.root_post_id,
    parent_post_id: options.parent_post_id,
    url_id: options.url_id,
    url: options.url,
    broadcast: options.broadcast,
    privacy: options.privacy,
    is_anonymous: options.is_anonymous,
    community_id: options.community_id,
    experience_template_key: options.experience_template_key,
    structured_data: options.structured_data,
  })
  // Test posts bypass the moderation pipeline — approve immediately so
  // they are visible to all users in search/feed queries.
  await approveTestPost(post!.id)
  return post
}

/**
 * Real, full-behavior community-post fixture: goes through the actual `createPost`
 * write path so community authorization/restriction enforcement (ban checks,
 * membership, restriction decisions, archived-community checks) runs for real.
 * Relocated here (from `@voucha/test-helpers`) because that logic cannot be safely
 * reimplemented as raw SQL without changing what tests that assert on it are
 * actually testing — see `@services/communities/restrictions`.
 */
export async function createCommunityPostFixture(
  currentUser: PrivateUser,
  communityId: string,
  attrs?: Partial<CreatePostInput>,
): Promise<Post> {
  const random = createRandomString(8)
  const { community_id: _ignored, ...restAttrs } = attrs ?? {}
  const isComment = restAttrs.post_type === 'comment'
  const post = await createPost(currentUser, WEB_PROVENANCE, {
    post_type: 'discussion',
    title: isComment ? undefined : `Community Post ${random}`,
    markdown: `Community post content ${random}`,
    broadcast: 'everyone',
    privacy: 'public',
    ...(isComment ? {} : { community_id: communityId }),
    ...restAttrs,
  })
  if (!post) throw new Error('Failed to create community post fixture')
  // Auto-approve clearance so the post is visible in anonymous searches,
  // matching the behaviour of insertTestPost (which defaults clearanceStatus to 'approved').
  await setTestPostClearanceStatus(post.id, 'approved', currentUser.id)
  return post
}

export async function createCommunityWithApprovedPosts(owner: PrivateUser, count = 2) {
  const random = createRandomString(8)
  const community = await insertTestCommunity({
    createdById: owner.id,
    slug: `pinned-api-${random}`,
    post_approval_required_at: new Date(),
  })
  await insertTestCommunityMember({
    communityId: community.id,
    userId: owner.id,
    role: 'owner',
  })

  const postIds: string[] = []
  for (let i = 0; i < count; i++) {
    const post = await createCommunityPostFixture(owner, community.id, {
      title: `Pinned API Post ${i} ${random}`,
      markdown: 'content',
    })
    await approvePublication(owner, community.id, post.id, {
      reviewVersion: await getTestPostReviewVersion(post.id),
    })
    postIds.push(post.id)
  }

  return { community, postIds }
}
