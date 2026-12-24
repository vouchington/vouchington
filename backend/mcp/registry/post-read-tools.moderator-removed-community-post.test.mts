import { describe, expect, it } from 'vitest'
import {
  createRandomString,
  createTestUser,
  insertTestCommunityMember,
  insertTestExperience,
  insertTestPost,
} from '@voucha/test-helpers'
import { insertTestCommunityPostReview } from '@voucha/test-helpers/entities/community-post-reviews'
import { createUnpublishedPostCommunity } from '@voucha/test-helpers/author-unpublished-community-post'
import { createTestPlusMcpCaller } from '@voucha/test-helpers/mcp-plus-caller'
import {
  callRejectedMcpTool,
  callStructuredMcpTool,
  optionArgs,
} from '@voucha/test-helpers/mcp-tool-contract'
import { unpublishPost } from '@services/communities/publications/unpublish'
import { replaceReviewExperienceLinks } from '@services/posts/review-experience-links'

const SCOPES = ['posts:read', 'posts:write'] as const

describe('MCP tools on a post removed from a community', () => {
  it('let its moderator read it from the history, and not edit it', async () => {
    const [fixture, moderator] = await Promise.all([
      createUnpublishedPostCommunity(),
      createTestPlusMcpCaller(),
    ])
    const member = await createTestUser()
    const communityId = fixture.community.id
    await insertTestCommunityMember({ communityId, userId: moderator.id, role: 'moderator' })
    await insertTestCommunityMember({ communityId, userId: member.id })
    const value = createRandomString(10)
    const postId = await insertTestPost({
      title: `Removed ${value}`,
      slug: `removed-${value}`,
      markdown: 'Text a moderator removed',
      createdById: fixture.author.id,
      communityId,
      postType: 'review',
    })
    await insertTestCommunityPostReview({ communityId, postId })
    const experienceId = await insertTestExperience({
      title: `Linked ${value}`,
      slug: `linked-${value}`,
      createdById: fixture.author.id,
    })
    await replaceReviewExperienceLinks(fixture.author, postId, false, [experienceId], {})
    await unpublishPost(fixture.owner, communityId, postId)

    const history = await callStructuredMcpTool(
      moderator,
      'read_community_moderation',
      optionArgs('read_modlog', { community: communityId }),
      ['community-moderation:read'],
    )
    expect(history).toMatchObject({ posts: { [postId]: { can_open: true } } })
    const details = { option: 'details', arguments: { post_id: postId } }
    expect(await callStructuredMcpTool(moderator, 'read_posts', details, SCOPES)).toMatchObject({
      success: true,
      post: { id: postId },
      review_linked_experiences: [{ id: experienceId }],
    })
    const edit = { option: 'edit', arguments: { id: postId, title: 'Taken over' } }
    await callRejectedMcpTool(moderator, 'act_on_post', edit, SCOPES)
  })
})
