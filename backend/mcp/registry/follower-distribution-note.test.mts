import { describe, expect, it, onTestFinished, vi } from 'vitest'
import * as provider from '@modules/openai-utils/moderate'
import {
  createOpenAIModerationResponse,
  createTestPost,
  createTestUser,
  overrideDynamicConfigFieldsForTest,
} from '@voucha/test-helpers'
import { createTestPlusMcpCaller } from '@voucha/test-helpers/mcp-plus-caller'
import {
  callRejectedMcpTool,
  callStructuredMcpTool,
  optionArgs,
} from '@voucha/test-helpers/mcp-tool-contract'
import {
  FOLLOWER_DISTRIBUTION_NOTE_MAX,
  userProductLimitsConfig,
} from '@services/user-product-limits'

describe('MCP follower notes', () => {
  it.each(['share', 'send'])('act_on_post %s counts trimmed note code points', async option => {
    const sender = await createTestPlusMcpCaller()
    const post = await createTestPost({ user: await createTestUser(), privacy: 'public' })
    onTestFinished(
      overrideDynamicConfigFieldsForTest(userProductLimitsConfig, {
        follower_distribution_note_max: 2,
      }),
    )
    const check = vi
      .spyOn(provider, 'requestOpenAIModeration')
      .mockResolvedValueOnce(createOpenAIModerationResponse())
    onTestFinished(() => check.mockRestore())
    const scopes = ['posts:read', 'posts:write'] as const
    const args = (note: string) =>
      optionArgs(option, {
        id: post.id,
        note,
        ...(option === 'send' ? { audience: 'all_followers' } : {}),
      })
    const rejected = await callRejectedMcpTool(sender, 'act_on_post', args(' a😃b '), scopes)
    expect(JSON.parse(rejected)).toMatchObject({ error: { status: 400 } })
    // Cross the published ceiling with whitespace alone, even at a reduced runtime limit.
    const padded = `${' '.repeat(FOLLOWER_DISTRIBUTION_NOTE_MAX)}a😃 `
    const result = await callStructuredMcpTool(sender, 'act_on_post', args(padded), scopes)
    expect(result).toMatchObject({ status: 'accepted' })
    expect(check).toHaveBeenCalledOnce()
  })
})
