import { participationWriteGroups } from './participation-write-groups.mts'
import { describe, expect, it } from 'vitest'
import { ALL_TOOLS } from './index.mts'
import { communityModerationGroups } from '../community-moderation-tools.mts'
import { communityModerationReadQueues } from '../community-moderation-read-queues.mts'
import { userMergedAccountGroups } from './user-merged-account-tools.mts'
import { userMergedParticipationGroups } from './user-merged-participation-tools.mts'
import { userMergedReadingGroups } from './user-merged-reading-tools.mts'

/** Find post-shaped records anywhere in a tool's inline output contract. */
function containsPost(schema: unknown): boolean {
  if (!schema || typeof schema !== 'object') return false
  if (Array.isArray(schema)) return schema.some(containsPost)
  const object = schema as Record<string, unknown>
  const properties = object['properties'] as Record<string, unknown> | undefined
  if (properties?.['post_type'] && properties['title'] && properties['markdown']) return true
  return Object.values(object).some(containsPost)
}

const pending = 'read_community_moderation(list_pending_posts)'

function postToolsFor(audience: 'user' | 'community_moderation') {
  const groups = [
    ...participationWriteGroups,
    ...userMergedAccountGroups,
    ...userMergedParticipationGroups,
    ...userMergedReadingGroups,
    ...communityModerationGroups,
  ]
  return ALL_TOOLS.filter(tool => tool.meta?.audience === audience)
    .flatMap(tool => {
      const group = groups.find(candidateGroup => candidateGroup.name === tool.schema.name)
      const options = group?.options ?? [{ option: null, source: tool }]
      return options.map(({ option, source }) => ({
        name: option ? `${tool.schema.name}(${option})` : tool.schema.name,
        function: source.function,
        outputSchema: source.meta?.outputSchema,
      }))
    })
    .filter(tool => containsPost(tool.outputSchema))
}

describe('registered MCP post outputs', () => {
  it('routes pending community posts through the masking and sanitizing transforms', () => {
    const names = postToolsFor('community_moderation').map(tool => tool.name)
    expect(names).toEqual([pending])
    const handler = String(communityModerationReadQueues['list_pending_posts'])
    expect(handler).toMatch(/\blabelAndMaskPosts\b/)
    expect(handler).toMatch(/\bsanitizePendingPost\b/)
  })

  it('routes user post and recommendation outputs through a sanitizing transform', () => {
    const postTools = postToolsFor('user')
    expect(postTools.length).toBeGreaterThan(0)
    for (const tool of postTools) {
      const implementation = String(tool.function)
      const shared = /\b(toMcpPosts?|toWrittenMcpPost|loadMcpPosts|toMcpRecommendations?)\b/.test(
        implementation,
      )
      const inlineSearch =
        /\bsanitizePromptInjection\b/.test(implementation) &&
        /\bwrapExternalContent\b/.test(implementation)
      expect({
        tool: tool.name,
        sanitized: shared || inlineSearch,
      }).toEqual({
        tool: tool.name,
        sanitized: true,
      })
    }
  })
})
