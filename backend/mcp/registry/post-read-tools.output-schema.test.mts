import { getRegisteredToolByName } from '@voucha/mcp/registry/index'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import getPostAncestorsTool from '../get-post-ancestors.mts'
import getPostDescendantsTool from '../get-post-descendants.mts'
import getPostTool from '../get-post.mts'
import getStoryTool from '../get-story.mts'
import { mcpPostSchema } from '../mcp-post-output.mts'
import { PUBLIC_POST_FIELDS } from '@services/posts/public-post-projection'
import { mcpStoryItemSchema, mcpStorySchema } from '../mcp-story-output.mts'
import { assertLocalSchemaRefs, inlineSchemaReferences } from '@vouchington/mcp-server/schema'
import type { Tool } from '@services/openai-agents/tool-types'

type JsonSchema = Record<string, unknown>
type RequestContracts = {
  components: Record<string, JsonSchema>
  paths: Record<string, { get?: unknown }>
}

const contracts = JSON.parse(
  readFileSync(
    new URL('../../../api-contracts/v1/request-contracts.json', import.meta.url),
    'utf8',
  ),
) as RequestContracts

// The read tools return a leaner shape than their REST twins, so each owns its result schema. Every
// field must stay exactly the schema the REST contract documents in the generated runtime contract bundle.
function documented(component: string, property: string): unknown {
  const schema = contracts.components[component]
  const properties = schema?.['properties'] as Record<string, JsonSchema> | undefined
  const documentedProperty = properties?.[property]
  if (!documentedProperty)
    throw new Error(`${component}.${property} is not in the runtime contract bundle`)
  return inlineSchemaReferences(documentedProperty, contracts.components)
}

function propertiesOf(schema: JsonSchema): Record<string, unknown> {
  return schema['properties'] as Record<string, unknown>
}

function branches(tool: { meta?: Tool['meta'] }): JsonSchema[] {
  const schema = tool.meta?.outputSchema as unknown as { oneOf?: JsonSchema[] } | undefined
  if (!schema?.oneOf) throw new Error('the tool has no found-or-not-found output schema')
  return schema.oneOf
}

describe('post and story read tool output schemas', () => {
  it('takes every post field from the Post contract', () => {
    const properties = propertiesOf(mcpPostSchema(true))

    expect(Object.keys(properties)).toEqual([
      ...PUBLIC_POST_FIELDS,
      'topic_recommendation',
      'hacker_news_references',
    ])
    expect(properties['topic_recommendation']).toEqual(documented('Post', 'topic_recommendation'))
    const referenceProperties = propertiesOf(properties['hacker_news_references'] as JsonSchema)
    const counts = propertiesOf(
      inlineSchemaReferences(
        contracts.components['HackerNewsReferenceCounts']!,
        contracts.components,
      ),
    )
    for (const [field, schema] of Object.entries(counts))
      expect(referenceProperties[field]).toEqual(schema)
    for (const field of PUBLIC_POST_FIELDS) {
      expect(properties[field]).toEqual(documented('Post', field))
    }
  })

  it('documents experience details using the REST Post contract', () => {
    const found = propertiesOf(branches(getPostTool)[0]!)
    const post = propertiesOf(found['post'] as JsonSchema)
    expect(post['experience_template_key']).toEqual(documented('Post', 'experience_template_key'))
    expect(post['structured_data']).toEqual(documented('Post', 'structured_data'))
  })

  it('takes every story field from the Story contract', () => {
    const properties = propertiesOf(mcpStorySchema())

    expect(Object.keys(properties)).toEqual([
      'id',
      'title',
      'cluster_reason',
      'published_at',
      'official_rss_feed_item_id',
      'created_at',
      'updated_at',
    ])
    for (const [field, schema] of Object.entries(properties)) {
      expect(schema).toEqual(documented('Story', field))
    }
  })

  it('takes the story article ids, link and dates from the RSS contracts', () => {
    const properties = propertiesOf(mcpStoryItemSchema())

    expect(properties['id']).toEqual(documented('ViewRssFeedItem', 'id'))
    expect(properties['guid']).toEqual(documented('ViewRssFeedItem', 'guid'))
    expect(properties['published_at']).toEqual(documented('ViewRssFeedItem', 'published_at'))
    expect(properties['url']).toEqual(documented('ViewUrl', 'url'))
    expect(properties['rss_feed_id']).toEqual(documented('ViewRssFeed', 'id'))
    expect(properties['rss_feed_title']).toEqual(documented('ViewRssFeed', 'title'))
  })

  it.each([
    ['read_posts', getPostDescendantsTool],
    ['get_story', getStoryTool],
  ])('takes the page info of %s from the PageInfo contract', (_name, tool) => {
    const found = propertiesOf(branches(tool)[0]!)
    const pageInfo = propertiesOf(found['page_info'] as JsonSchema)

    expect(Object.keys(pageInfo)).toEqual(['has_next_page', 'start_cursor', 'end_cursor'])
    for (const field of Object.keys(pageInfo)) {
      expect(pageInfo[field]).toEqual(documented('PageInfo', field))
    }
  })

  it.each([
    ['read_posts', getPostTool, ['post'], ['review_linked_experiences', 'community_review_state']],
    ['read_posts', getPostAncestorsTool, ['ancestors', 'page_info'], []],
    ['read_posts', getPostDescendantsTool, ['descendants', 'page_info'], []],
    ['get_story', getStoryTool, ['story', 'items', 'page_info'], []],
  ] as const)('publishes %s as a found-or-not-found object', (name, tool, fields, optional) => {
    const schema = tool.meta?.outputSchema as JsonSchema
    const [found, notFound] = branches(tool)

    expect(getRegisteredToolByName(name)?.schema.name).toBe(name)
    expect(schema['type']).toBe('object')
    expect(Object.keys(propertiesOf(found!))).toEqual(['success', ...fields, ...optional])
    expect(found!['required']).toEqual(['success', ...fields])
    expect(found!['additionalProperties']).toBe(false)
    expect(propertiesOf(notFound!)).toEqual({
      success: { const: false },
      error: { type: 'string' },
    })
    assertLocalSchemaRefs(schema)
  })

  it.each([
    ['read_posts', getPostTool, '/api/v1/posts/{idOrSlug}'],
    ['read_posts', getPostAncestorsTool, '/api/v1/posts/{idOrSlug}/ancestors'],
    ['read_posts', getPostDescendantsTool, '/api/v1/posts/{idOrSlug}/descendants'],
    ['get_story', getStoryTool, '/api/v1/stories/{id}'],
  ] as const)('names the documented REST twin of %s', (_name, tool, path) => {
    const [endpoint] = tool.meta?.api ?? []

    expect(endpoint?.method).toBe('GET')
    expect(endpoint?.path.replace(/:(\w+)/g, '{$1}')).toBe(path)
  })

  it.each([
    ['read_posts', getPostTool],
    ['read_posts', getPostAncestorsTool],
    ['read_posts', getPostDescendantsTool],
    ['get_story', getStoryTool],
  ] as const)('reads with the posts:read scope and declares %s read-only', (_name, tool) => {
    expect(tool.meta?.requiredScopes).toEqual(['posts:read'])
    expect(tool.meta?.annotations).toEqual({ readOnlyHint: true })
    expect(tool.meta?.audience).toBe('user')
    expect(tool.meta?.title).toBeTruthy()
  })
})
