import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { SCOPE_DEFINITIONS, type ApiScope } from '@modules/scopes'
import { ALL_TOOLS } from '@voucha/mcp/registry/index'
import {
  ADMIN_MCP_SERVER_CONFIG,
  COMMUNITY_MODERATION_MCP_SERVER_CONFIG,
  USER_MCP_SERVER_CONFIG,
} from '../config.mts'
import { listMcpToolsForUser } from '../list-tools.mts'

const moderationScopes: ApiScope[] = ['community-moderation:read', 'community-moderation:write']
const allScopes = Object.keys(SCOPE_DEFINITIONS) as ApiScope[]
const nonModerationScopes = allScopes.filter(
  scope => SCOPE_DEFINITIONS[scope].audience === 'user' && !moderationScopes.includes(scope),
)
const plus = { id: 'moderation-grant-budget', roles: [], membership_plan: 'plus' as const }
const names = [
  'read_community_moderation',
  'add_community_moderation',
  'update_community_moderation',
  'remove_community_moderation',
]
// Pin the exact-grant listing including explicit message and household grants.
const PLUS_WITHOUT_MODERATION_DIGEST =
<<<<<<< HEAD
  '4c9a7648447dcf563868040877e971f4bca72bed707593ecd3f43e0f539fe9a0'
const PRE_MESSAGE_DIGEST = 'a16d5c9f0abe3664579e1d9d48f22384bf539ebdc45dd8e7e69b2815c352f0b1'
const UMBRELLA_ONLY_DIGEST = '7d7cc2c1561ca5ea52517619057270a3b2e4dd132d0f3293cfd4f3ae90878b15'
=======
  'c961e433292fb0519420ada8e010fe0f31548eeab89e7a285bd15eaad9c87695'
const PRE_MESSAGE_DIGEST = '2df15cb6016037b677564c4088dbbaade63b735ed208e0489bf549f848d342ea'
const UMBRELLA_ONLY_DIGEST = '45990560ceb6910439f7c7102e02138bc3842a181862d26c5eddf8bf59bce83d'
>>>>>>> 4c35983709 (fix: one moderation report per follower note)
// Released native MCP bridges (.NET MemberMcpInputSchema, Swift NativeChatMCPInputSchema) reject
// the whole catalog when an array has `uniqueItems: true` and `maxItems` above this bound.
const NATIVE_UNIQUE_ITEMS_MAX_ITEMS = 256
const findOversizedUniqueArrays = (node: unknown, path: string): string[] => {
  if (Array.isArray(node))
    return node.flatMap((child, i) => findOversizedUniqueArrays(child, `${path}[${i}]`))
  if (typeof node !== 'object' || node === null) return []
  const record = node as Record<string, unknown>
  const own =
    record.uniqueItems === true &&
    typeof record.maxItems === 'number' &&
    record.maxItems > NATIVE_UNIQUE_ITEMS_MAX_ITEMS
      ? [`${path} maxItems=${record.maxItems}`]
      : []
  return [
    ...own,
    ...Object.entries(record).flatMap(([key, child]) =>
      findOversizedUniqueArrays(child, `${path}.${key}`),
    ),
  ]
}
const digest = (tools: unknown) => createHash('sha256').update(JSON.stringify(tools)).digest('hex')

describe('community moderation exact-grant catalog boundaries', () => {
  it('adds exact-grant tools to the existing Plus listing without moderation grants', () => {
    const tools = listMcpToolsForUser(plus, nonModerationScopes, USER_MCP_SERVER_CONFIG)
    expect(tools).toHaveLength(70)
    expect(digest(tools)).toBe(PLUS_WITHOUT_MODERATION_DIGEST)
    expect(
      digest(
        tools.filter(
          tool =>
            ![
              'read_my_messages',
              'manage_my_messages',
              'read_my_households',
              'manage_my_households',
            ].includes(tool.name),
        ),
      ),
    ).toBe(PRE_MESSAGE_DIGEST)
    expect(tools.some(tool => names.includes(tool.name))).toBe(false)
  })

  it('preserves the umbrella-only listing without granting financial or moderation scopes', () => {
    const tools = listMcpToolsForUser(
      plus,
      ['mcp.user:read', 'mcp.user:write'],
      USER_MCP_SERVER_CONFIG,
    )
    expect(tools).toHaveLength(62)
    expect(digest(tools)).toBe(UMBRELLA_ONLY_DIGEST)
    expect(tools.some(tool => names.includes(tool.name))).toBe(false)
  })

  it('has exactly 70 tools when every user tool is authorized', () => {
    const caller = {
      ...plus,
      membership_plan: 'pro' as const,
      roles: [...new Set(ALL_TOOLS.flatMap(tool => Object.keys(tool.roles ?? {})))],
    }
    expect(listMcpToolsForUser(caller, allScopes, USER_MCP_SERVER_CONFIG, true)).toHaveLength(70)
  })

  it('keeps moderation scopes off the user listing and serves the free reader on its audience', () => {
    const scopes: ApiScope[] = [
      'topics:read',
      'posts:read',
      'rss-feeds:read',
      'rss-feed-items:read',
      'feeds:read',
      'reference-data:read',
    ]
    const caller = { ...plus, membership_plan: null }
    const before = listMcpToolsForUser(caller, scopes, USER_MCP_SERVER_CONFIG)
    const userAfter = listMcpToolsForUser(
      caller,
      [...scopes, 'community-moderation:read'],
      USER_MCP_SERVER_CONFIG,
    )
    const community = listMcpToolsForUser(
      caller,
      ['community-moderation:read'],
      COMMUNITY_MODERATION_MCP_SERVER_CONFIG,
    )
    expect(before).toHaveLength(9)
    expect(userAfter).toEqual(before)
    expect(community.map(tool => tool.name)).toEqual([names[0]])
  })

  it('keeps moderator tools off the admin server', () => {
    const caller = { ...plus, roles: ['administrator'], membership_plan: 'pro' as const }
    const tools = listMcpToolsForUser(caller, allScopes, ADMIN_MCP_SERVER_CONFIG, true)
    expect(tools.some(tool => names.includes(tool.name))).toBe(false)
  })

  it('keeps uniqueItems arrays within the bound released native clients accept', () => {
    const caller = {
      ...plus,
      membership_plan: 'pro' as const,
      roles: [...new Set(ALL_TOOLS.flatMap(tool => Object.keys(tool.roles ?? {})))],
    }
    const offenders = [USER_MCP_SERVER_CONFIG, ADMIN_MCP_SERVER_CONFIG].flatMap(config =>
      listMcpToolsForUser(caller, allScopes, config, true).flatMap(tool =>
        findOversizedUniqueArrays(tool.inputSchema, tool.name),
      ),
    )
    expect(offenders).toEqual([])
  })
})
