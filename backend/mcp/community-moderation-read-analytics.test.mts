import { describe, expect, it } from 'vitest'
import {
  createRandomString,
  createTestUser,
  insertTestCommunity,
  insertTestCommunityMember,
  insertTestCommunityPostReview,
  insertTestModeratorAction,
  insertTestPost,
  archiveTestCommunity,
} from '@voucha/test-helpers'
import {
  createPublishedPost,
  removeByRule,
} from '@voucha/test-helpers/api/v1/communities/modlog-history-test-support'
import { createTestPlusMcpCaller } from '@voucha/test-helpers/mcp-plus-caller'
import { callStructuredMcpTool, optionArgs } from '@voucha/test-helpers/mcp-tool-contract'

describe('community moderation MCP read_modlog', () => {
  it('returns the posts history names, with their titles marked as outside text', async () => {
    const owner = await createTestPlusMcpCaller()
    const author = await createTestUser()
    const community = await insertTestCommunity({ createdById: owner.id })
    await insertTestCommunityMember({ communityId: community.id, userId: owner.id, role: 'owner' })
    const random = createRandomString(10)
    const postId = await insertTestPost({
      title: `Removed ${random}`,
      slug: `removed-${random}`,
      createdById: author.id,
      markdown: random,
      communityId: community.id,
    })
    await insertTestCommunityPostReview({ communityId: community.id, postId })
    await insertTestModeratorAction({
      communityId: community.id,
      actorId: owner.id,
      actionType: 'remove',
      postId,
    })

    const result = await callStructuredMcpTool(
      { ...owner, membership_plan: null },
      'read_community_moderation',
      optionArgs('read_modlog', { community: community.slug }),
      ['community-moderation:read'],
    )

    const post = (result.posts as Record<string, { title_state: string; title: string }>)[postId]
    expect(post?.title_state).toBe('shown')
    expect(post?.title).toContain(`Removed ${random}`)
    expect(post?.title).not.toBe(`Removed ${random}`)
  })

  it('marks each member-written string of a row as outside text exactly once', async () => {
    const post = await createPublishedPost()
    // A comment's root link needs a root that stays open, so it hangs off a second post.
    const rootSlug = `modlog-root-${createRandomString(10)}`
    const rootId = await insertTestPost({
      title: rootSlug,
      slug: rootSlug,
      createdById: post.author.id,
      markdown: rootSlug,
      communityId: post.community.id,
    })
    await insertTestCommunityPostReview({ communityId: post.community.id, postId: rootId })
    const commentId = await insertTestPost({
      postType: 'comment',
      parentId: rootId,
      rootId,
      communityId: post.community.id,
      createdById: post.author.id,
      title: '',
      slug: `modlog-comment-${post.postId}`,
      markdown: 'A comment.',
    })
    await insertTestModeratorAction({
      communityId: post.community.id,
      actorId: post.owner.id,
      actionType: 'approve',
      postId: commentId,
    })
    await removeByRule(post)

    const result = await callStructuredMcpTool(
      { ...post.owner, membership_plan: null },
      'read_community_moderation',
      optionArgs('read_modlog', { community: post.community.slug }),
      ['community-moderation:read'],
    )

    const posts = result.posts as Record<string, Record<string, string>>
    const rules = Object.values(result.automod_rules as Record<string, { rule_text: string }>)
    expectWrappedOnce(posts[post.postId]!.title!, post.title)
    expectWrappedOnce(posts[commentId]!.root_slug!, rootSlug)
    expect(rules).toHaveLength(1)
    expectWrappedOnce(rules[0]!.rule_text, 'No adverts.')
  })

  it('offers no Reinstate in an archived community', async () => {
    const post = await createPublishedPost()
    const { sourceKey } = await removeByRule(post)
    const readPost = async () => {
      const result = await callStructuredMcpTool(
        { ...post.owner, membership_plan: null },
        'read_community_moderation',
        optionArgs('read_modlog', { community: post.community.slug }),
        ['community-moderation:read'],
      )
      return (result.posts as Record<string, { reinstate_source_key: string | null }>)[post.postId]
    }
    await expect(readPost()).resolves.toMatchObject({ reinstate_source_key: sourceKey })

    await archiveTestCommunity({ communityId: post.community.id, archivedById: post.owner.id })

    await expect(readPost()).resolves.toMatchObject({ reinstate_source_key: null })
  })
})

function expectWrappedOnce(value: string, text: string) {
  expect(value).toContain(text)
  expect(value.match(/<external-content /g)).toHaveLength(1)
  expect(value.match(/<\/external-content>/g)).toHaveLength(1)
  expect(value.match(/Note: The content above/g)).toHaveLength(1)
}
