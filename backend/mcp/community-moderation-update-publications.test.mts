import { getModerationReportById } from '@services/moderation-reports/get-by-id'
import { describe, expect, it } from 'vitest'
import {
  createTestUser,
  insertTestCommunity,
  insertTestModerationReport,
  insertTestCommunityMember,
  insertTestPost,
  getTestPostReviewVersion,
} from '@voucha/test-helpers'
import {
  insertTestCommunityPostReview,
  insertTestPendingCommunityPostReview,
} from '@voucha/test-helpers/entities/community-post-reviews'
import { readAdminWorkflowTraining } from '@voucha/test-helpers/admin-workflow-fixtures'
import { createTestPlusMcpCaller } from '@voucha/test-helpers/mcp-plus-caller'
import {
  callRejectedMcpTool,
  callStructuredMcpTool,
  expectMcpToolFunctionThrows,
  optionArgs,
} from '@voucha/test-helpers/mcp-tool-contract'
import { getPublicationReview } from '@services/communities/publications/access'

const scopes = ['community-moderation:read', 'community-moderation:write'] as const

describe('community moderation MCP publication decisions — real PostgreSQL and Valkey', () => {
  it.each([
    { status: 'approved', initial: 'pending', expected: { approved_at: expect.any(Date) } },
    { status: 'rejected', initial: 'pending', expected: { rejected_at: expect.any(Date) } },
    {
      status: 'unpublished',
      initial: 'approved',
      expected: { unpublished_at: expect.any(Date) },
    },
  ] as const)(
    'records the $status decision without agent training feedback',
    async ({ status, initial, expected }) => {
      const moderator = await createTestPlusMcpCaller()
      const author = await createTestUser()
      const community = await insertTestCommunity({
        createdById: moderator.id,
        post_approval_required_at: new Date(),
      })
      await insertTestCommunityMember({
        communityId: community.id,
        userId: moderator.id,
        role: 'owner',
      })
      const postId = await insertTestPost({
        title: 'Community publication',
        slug: `training-publication-${crypto.randomUUID().slice(0, 8)}`,
        markdown: 'A pending publication for moderation.',
        createdById: author.id,
        communityId: community.id,
      })
      if (initial === 'approved') {
        await insertTestCommunityPostReview({
          communityId: community.id,
          postId,
          submittedById: author.id,
        })
      } else {
        await insertTestPendingCommunityPostReview({
          communityId: community.id,
          postId,
          submittedById: author.id,
        })
      }
      const reportId = await insertTestModerationReport({
        entityType: 'post',
        entityId: postId,
        reporterUserId: moderator.id,
      })
      expect(await readAdminWorkflowTraining(moderator.id)).toEqual([])

      if (status === 'approved') {
        await expectMcpToolFunctionThrows(
          moderator,
          'update_community_moderation',
          optionArgs('moderate_post', {
            community: community.slug,
            postId,
            status,
            review_version: 'a'.repeat(64),
          }),
          { status: 409, code: 'COMMUNITY_POST_CONTENT_CHANGED' },
        )
      }

      const result = await callStructuredMcpTool(
        moderator,
        'update_community_moderation',
        optionArgs('moderate_post', {
          community: community.slug,
          postId,
          status,
          ...(status !== 'unpublished'
            ? { review_version: await getTestPostReviewVersion(postId) }
            : {}),
        }),
        scopes,
      )

      expect(result).toEqual({ success: true })
      expect(await getModerationReportById(reportId)).toMatchObject({
        status: status === 'approved' ? 'pending' : 'actioned',
      })
      expect(await getPublicationReview(community.id, postId)).toMatchObject({
        ...expected,
        ...(status !== 'unpublished'
          ? { reviewed_by_id: moderator.id }
          : { unpublished_by_id: moderator.id }),
      })
      expect(await readAdminWorkflowTraining(moderator.id)).toEqual([])
    },
  )

  it('tells an MCP client that the post changed since it was read', async () => {
    const moderator = await createTestPlusMcpCaller()
    const author = await createTestUser()
    const community = await insertTestCommunity({
      createdById: moderator.id,
      post_approval_required_at: new Date(),
    })
    await insertTestCommunityMember({
      communityId: community.id,
      userId: moderator.id,
      role: 'owner',
    })
    const postId = await insertTestPost({
      title: 'Edited community publication',
      slug: `edited-publication-${crypto.randomUUID().slice(0, 8)}`,
      markdown: 'A pending publication that changes under the moderator.',
      createdById: author.id,
      communityId: community.id,
    })
    await insertTestPendingCommunityPostReview({
      communityId: community.id,
      postId,
      submittedById: author.id,
    })

    const refused = await callRejectedMcpTool(
      moderator,
      'update_community_moderation',
      optionArgs('moderate_post', {
        community: community.slug,
        postId,
        status: 'approved',
        review_version: 'a'.repeat(64),
      }),
      scopes,
    )

    expect(JSON.parse(refused)).toMatchObject({
      error: { status: 409, code: 'COMMUNITY_POST_CONTENT_CHANGED', retryable: false },
    })
  })

  it('does not record training feedback for a platform moderator override', async () => {
    const moderator = await createTestPlusMcpCaller({ extraRoles: ['moderator'] })
    const author = await createTestUser()
    const community = await insertTestCommunity({
      createdById: moderator.id,
      post_approval_required_at: new Date(),
    })
    const postId = await insertTestPost({
      title: 'Pending platform-reviewed publication',
      slug: `training-platform-publication-${crypto.randomUUID().slice(0, 8)}`,
      markdown: 'A pending publication for platform moderation.',
      createdById: author.id,
      communityId: community.id,
    })
    await insertTestPendingCommunityPostReview({
      communityId: community.id,
      postId,
      submittedById: author.id,
    })
    await expectMcpToolFunctionThrows(
      moderator,
      'update_community_moderation',
      optionArgs('moderate_post', {
        community: community.slug,
        postId,
        status: 'approved',
        reason_code: 'staff_approved',
        review_version: 'a'.repeat(64),
      }),
      { status: 409, code: 'COMMUNITY_POST_CONTENT_CHANGED' },
    )

    await callStructuredMcpTool(
      moderator,
      'update_community_moderation',
      optionArgs('moderate_post', {
        community: community.slug,
        postId,
        status: 'approved',
        reason_code: 'staff_approved',
        review_version: await getTestPostReviewVersion(postId),
      }),
      scopes,
    )

    expect(await getPublicationReview(community.id, postId)).toMatchObject({
      platform_override_action: 'approve',
      platform_override_by_id: moderator.id,
    })
    const reportId = await insertTestModerationReport({
      entityType: 'post',
      entityId: postId,
      reporterUserId: moderator.id,
    })
    await callStructuredMcpTool(
      moderator,
      'update_community_moderation',
      optionArgs('moderate_post', {
        community: community.slug,
        postId,
        status: 'unpublished',
        reason_code: 'staff_unpublished',
      }),
      scopes,
    )
    expect(await getModerationReportById(reportId)).toMatchObject({
      status: 'actioned',
      resolved_by_id: moderator.id,
    })
    expect(await readAdminWorkflowTraining(moderator.id)).toEqual([])
  })
})
