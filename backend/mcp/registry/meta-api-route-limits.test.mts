import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import type { Tool } from '@services/openai-agents/tool-types'
import type { ToolApiEndpoint } from '@vouchington/mcp-server/types'
import { ALL_TOOLS } from './index.mts'

// MCP charges a tool call to the rate-limit bucket of each REST route in `meta.api`, so a tool that
// forgets to declare its REST twin skips that route's limit. These tools are read-only aggregates
// built from data stores, with no REST route to charge.
const NO_REST_TWIN = new Set(['get_domain_ratings'])

const isMcpTool = (tool: Tool) => tool.meta?.audience != null
const mcpTools = ALL_TOOLS.filter(isMcpTool)
const sameEndpoint = (a: ToolApiEndpoint, b: ToolApiEndpoint) =>
  a.method === b.method && a.path === b.path

// Every `enum` or `const` value a schema gives an argument, one argument at a time, through `oneOf`
// branches too.
function discriminatorCalls(schema: unknown): Record<string, unknown>[] {
  if (Array.isArray(schema)) return schema.flatMap(discriminatorCalls)
  if (typeof schema !== 'object' || schema === null) return []
  const { properties, oneOf, anyOf } = schema as Record<string, unknown>
  const own = Object.entries((properties ?? {}) as Record<string, Record<string, unknown>>).flatMap(
    ([name, property]) =>
      (
        (property['enum'] as unknown[] | undefined) ??
        ('const' in property ? [property['const']] : [])
      ).map(value => ({ [name]: value })),
  )
  return [...own, ...discriminatorCalls(oneOf), ...discriminatorCalls(anyOf)]
}

// The calls that can pick a route: no arguments, every discriminator value, and each argument merely
// present, since a route can also depend on whether an optional argument is given.
function routePickingCalls(schema: unknown): Record<string, unknown>[] {
  const root = (schema ?? {}) as Record<string, unknown>
  const branches = root['oneOf'] as Record<string, unknown>[] | undefined
  if (
    branches?.length &&
    branches.every(
      branch =>
        typeof branch['properties'] === 'object' &&
        branch['properties'] !== null &&
        'option' in branch['properties'],
    )
  ) {
    const defs = root['$defs'] as Record<string, unknown> | undefined
    return branches.flatMap(branch => {
      const properties = branch['properties'] as Record<string, Record<string, unknown>>
      const option = (properties['option']!['enum'] as string[])[0]!
      const argumentsSchema = properties['arguments']!
      const ref = argumentsSchema['$ref'] as string | undefined
      const resolved = ref ? defs?.[ref.slice('#/$defs/'.length)] : argumentsSchema
      return routePickingCalls(resolved).map(args => ({ option, arguments: args }))
    })
  }
  if (branches?.length) return branches.flatMap(branch => routePickingCalls(branch))
  const { properties } = root as { properties?: Record<string, unknown> }
  return [
    {},
    ...discriminatorCalls(schema),
    ...Object.keys(properties ?? {}).map(name => ({ [name]: 'present' })),
  ]
}
const selectedRoutes = (tool: Tool) => {
  const calls = routePickingCalls(tool.schema.parameters)
  // The news batch endpoint needs a predicate and a nested target together.
  if (tool.schema.name === 'manage_bookmark')
    calls.push({
      option: 'set',
      arguments: {
        predicate: 'read',
        targets: [{ entity_type: 'rss_feed_item', entity: randomUUID() }],
      },
    })
  return calls.flatMap(args => tool.meta!.selectApi!(args))
}

describe('MCP tools and their REST routes', () => {
  it('declares meta.api on every MCP tool that has a REST twin', () => {
    const undeclared = mcpTools.filter(tool => !tool.meta?.api).map(t => t.schema.name)

    // A new tool lands here until it names its REST twin, or is reviewed as having none.
    expect(undeclared.toSorted()).toEqual([...NO_REST_TWIN].toSorted())
  })

  it('declares every route as a REST method and a /api/v1 path', () => {
    const routes = mcpTools.flatMap(tool => tool.meta?.api ?? [])

    expect(routes.length).toBeGreaterThan(0)
    for (const { method, path } of routes) {
      expect(`${method}:${path}`).toMatch(/^(GET|POST|PUT|PATCH|DELETE):\/api\/v1\/\S+$/)
    }
  })

  describe('selectApi', () => {
    const selecting = mcpTools.filter(tool => tool.meta?.selectApi)

    it('is declared by the tools whose arguments pick among several routes', () => {
      expect(selecting.length).toBeGreaterThan(0)
    })

    it.each(selecting.map(tool => [tool.schema.name, tool] as const))(
      '%s selects only routes that its meta.api lists, and each of them for some call',
      (_name, tool) => {
        const listed = tool.meta!.api ?? []
        const selected = selectedRoutes(tool)

        expect(selected.length === 0).toBe(listed.length === 0)
        for (const endpoint of selected) {
          expect(listed.some(entry => sameEndpoint(entry, endpoint))).toBe(true)
        }
        for (const entry of listed) {
          expect(selected.some(endpoint => sameEndpoint(entry, endpoint))).toBe(true)
        }
      },
    )

    it('charges create_post to the community route only when community_id is given', () => {
      const { selectApi } = ALL_TOOLS.find(tool => tool.schema.name === 'create_post')!.meta!

      expect(selectApi!({ community_id: randomUUID() })).toEqual([
        { method: 'POST', path: '/api/v1/communities/:idOrSlug/posts' },
      ])
      expect(selectApi!({ post_type: 'discussion' })).toEqual([
        { method: 'POST', path: '/api/v1/posts' },
      ])
    })

    it('reaches both routes of a tool that picks one by whether an optional argument is given', () => {
      const scoped: ToolApiEndpoint = { method: 'POST', path: '/api/v1/scopes/:id/items' }
      const global: ToolApiEndpoint = { method: 'POST', path: '/api/v1/items' }
      const tool = {
        schema: {
          name: 'optional_argument_fixture',
          type: 'function',
          parameters: { type: 'object', properties: { scope_id: { type: 'string' } } },
          strict: null,
        },
        function: () => () => Promise.resolve({}),
        meta: {
          audience: 'user',
          api: [global, scoped],
          selectApi: (args: Record<string, unknown>) => [args['scope_id'] ? scoped : global],
        },
      } as unknown as Tool

      const selected = selectedRoutes(tool)

      expect(selected).toContainEqual(scoped)
      expect(selected).toContainEqual(global)
    })
  })
})
