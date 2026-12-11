import { beforeAll, describe, expect, it } from 'vitest'
import { callMcpTool } from '../../services/mcp-tools/call-tool.mts'
import { USER_MCP_SERVER_CONFIG } from '../../services/mcp-tools/config.mts'
import searchPostsTool from '../search-posts.mts'
import { getRegisteredToolByName } from '@voucha/mcp/registry/index'
import { callStructuredMcpTool, optionArgs } from '@voucha/test-helpers/mcp-tool-contract'
import { createTestUser } from '@voucha/test-helpers'
import { insertTestExperience } from '@voucha/test-helpers/entities/experiences'
import { insertTestTopic } from '@voucha/test-helpers/entities/topics'
import type { PrivateUser } from '@services/users/types'

describe('read_posts experience filters', () => {
  let user: PrivateUser & { membership_plan: null }
  let topicId: string
  let approvedId: string
  let deniedId: string
  const suffix = crypto.randomUUID()
  const slug = `experience-search-${suffix}`

  beforeAll(async () => {
    user = { ...(await createTestUser()), membership_plan: null }
    topicId = await insertTestTopic({ name: slug, slug, createdById: user.id, topicType: 'card' })
    approvedId = await insertTestExperience({
      title: `Approved ${suffix}`,
      slug: `approved-${suffix}`,
      createdById: user.id,
      topicId,
      result: 'approved',
      creditScoreRange: '670-739',
    })
    deniedId = await insertTestExperience({
      title: `Denied ${suffix}`,
      slug: `denied-${suffix}`,
      createdById: user.id,
      topicId,
      result: 'denied',
      creditScoreRange: '580-669',
    })
  })

  it('removes the replaced tool from the catalog', () => {
    expect(getRegisteredToolByName('read_experiences')).toBeUndefined()
  })

  it('filters by result and score using topic slugs and ids', async () => {
    const execute = searchPostsTool.function(user)
    const approved = await execute({ experience_topic: slug, experience_result: 'approved' })
    expect(approved).toMatchObject({
      success: true,
      results: [expect.objectContaining({ id: approvedId })],
    })
    const denied = await execute({
      experience_topic: topicId,
      experience_credit_score_range: '580-669',
    })
    expect(denied).toMatchObject({
      success: true,
      results: [expect.objectContaining({ id: deniedId })],
    })
    const none = await execute({
      experience_topic: topicId,
      experience_result: 'denied',
      experience_credit_score_range: '670-739',
    })
    expect(none).toMatchObject({ success: true, results: [] })
  })

  it.each([
    { experience_result: 'not-a-result' },
    { experience_credit_score_range: 'not-a-range' },
  ])('rejects unsupported filter values: %j', async args => {
    await expect(
      callMcpTool(
        'read_posts',
        optionArgs('search', args),
        user,
        ['posts:read'],
        USER_MCP_SERVER_CONFIG,
      ),
    ).rejects.toMatchObject({ code: -32602 })
  })

  it('reads structured data through canonical post details', async () => {
    const result = await callStructuredMcpTool(
      user,
      'read_posts',
      optionArgs('details', {
        post_id: approvedId,
      }),
      ['posts:read'],
    )
    expect(result).toMatchObject({
      success: true,
      post: {
        id: approvedId,
        experience_template_key: 'credit_card',
        structured_data: expect.objectContaining({
          result: 'approved',
          credit_score_range: '670-739',
        }),
      },
    })
  })

  it('pages matching experiences through read_posts with posts:read', async () => {
    const result = await callStructuredMcpTool(
      user,
      'read_posts',
      optionArgs('search', {
        experience_topic: topicId,
        experience_result: 'approved',
        limit: 1,
      }),
      ['posts:read'],
    )
    expect(result).toMatchObject({
      success: true,
      results: [expect.objectContaining({ id: approvedId })],
    })
  })
})
