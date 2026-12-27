import { describe, expect, it } from 'vitest'
import {
  createRandomString,
  createTestMembership,
  getPostHashtagSourcesForTest,
  getTestPostDeletedAt,
  insertTestExperience,
  insertTestPendingCommunityPostReview,
  insertTestPost,
} from '@voucha/test-helpers'
import { replaceReviewExperienceLinks } from '@services/posts/review-experience-links'
import {
  createUnpublishedPostCommunity,
  HELD_RULE_TEXT,
  insertUnpublishedPost,
} from '@voucha/test-helpers/author-unpublished-community-post'
import { callRejectedMcpTool, callStructuredMcpTool } from '@voucha/test-helpers/mcp-tool-contract'
import type { PrivateUser } from '@services/users/types'

const SCOPES = ['posts:read', 'posts:write'] as const
const TAG_SCOPES = ['entity-relations:read', 'entity-relations:write'] as const
const details = (postId: string) => ({ option: 'details', arguments: { post_id: postId } })

async function paying(user: PrivateUser) {
  await createTestMembership({ user_id: user.id, plan: 'plus' })
  return { ...user, membership_plan: 'plus' as const }
}

describe.each(['waiting', 'held'] as const)('MCP tools on a %s community post', state => {
  it('let its author add and remove a hashtag, and nobody else', async () => {
    const fixture = await createUnpublishedPostCommunity()
    const [author, member] = await Promise.all([paying(fixture.author), paying(fixture.member)])
    const { postId } = await insertUnpublishedPost(fixture, fixture.author, state)
    const tag = `#mcp-${createRandomString(8).toLowerCase()}`
    const add = { action: 'add_tag', post_id: postId, tag }
    const remove = { action: 'remove_tag', post_id: postId, tag }

    await callRejectedMcpTool(member, 'add_entity_relation', add, TAG_SCOPES)
    expect(
      await callStructuredMcpTool(author, 'add_entity_relation', add, TAG_SCOPES),
    ).toMatchObject({ post_id: postId })
    await callRejectedMcpTool(member, 'remove_entity_relation', remove, TAG_SCOPES)
    expect(await getPostHashtagSourcesForTest(postId)).toHaveLength(1)
    expect(
      await callStructuredMcpTool(author, 'remove_entity_relation', remove, TAG_SCOPES),
    ).toMatchObject({ removed: true })
    expect(await getPostHashtagSourcesForTest(postId)).toEqual([])
  })

  it('let its author read, edit and delete it, and nobody else', async () => {
    const fixture = await createUnpublishedPostCommunity()
    const [author, member] = await Promise.all([paying(fixture.author), paying(fixture.member)])
    const { postId } = await insertUnpublishedPost(fixture, fixture.author, state)
    const edit = { option: 'edit', arguments: { id: postId, title: 'Corrected title' } }

    expect(await callStructuredMcpTool(member, 'read_posts', details(postId), SCOPES)).toEqual({
      success: false,
      error: 'Post not found',
    })
    await callRejectedMcpTool(member, 'act_on_post', edit, SCOPES)
    await callRejectedMcpTool(member, 'delete_post', { id: postId }, SCOPES)

    const read = await callStructuredMcpTool(author, 'read_posts', details(postId), SCOPES)
    expect(read).toMatchObject({ success: true, post: { id: postId } })
    expect(JSON.stringify(read)).not.toContain(HELD_RULE_TEXT)
    await callRejectedMcpTool(
      author,
      'create_post',
      {
        idempotency_key: crypto.randomUUID(),
        post_type: 'comment',
        parent_post_id: postId,
        markdown: 'A reply to an unpublished post',
      },
      SCOPES,
    )
    expect(await callStructuredMcpTool(author, 'act_on_post', edit, SCOPES)).toMatchObject({
      success: true,
      post: { id: postId },
    })
    expect(await callStructuredMcpTool(author, 'delete_post', { id: postId }, SCOPES)).toEqual({
      success: true,
      outcome: 'deleted',
      message: 'Deleted.',
    })
    expect(await getTestPostDeletedAt(postId)).not.toBeNull()
  })
})

describe('MCP details of a waiting community review', () => {
  it('report its linked experiences to its author', async () => {
    const fixture = await createUnpublishedPostCommunity()
    const author = await paying(fixture.author)
    const value = createRandomString(10)
    const reviewId = await insertTestPost({
      title: `Waiting review ${value}`,
      slug: `waiting-review-${value}`,
      markdown: 'A review the community has not published',
      postType: 'review',
      createdById: author.id,
      communityId: fixture.community.id,
    })
    await insertTestPendingCommunityPostReview({
      communityId: fixture.community.id,
      postId: reviewId,
      submittedById: author.id,
    })
    const experienceId = await insertTestExperience({
      title: `Linked experience ${value}`,
      slug: `linked-experience-${value}`,
      createdById: author.id,
    })
    await replaceReviewExperienceLinks(author, reviewId, false, [experienceId], {})

    expect(
      await callStructuredMcpTool(author, 'read_posts', details(reviewId), SCOPES),
    ).toMatchObject({ success: true, review_linked_experiences: [{ id: experienceId }] })
  })
})
