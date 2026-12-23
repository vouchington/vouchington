import { optionArgs } from '@voucha/test-helpers/mcp-tool-contract'
import type { ApiScope } from '@modules/scopes'
import { createUserReferralLink } from '@services/user-referral-program-links'
import type { PrivateUser } from '@services/users/types'
import {
  createRandomString,
  createTestUser,
  insertTestUrl,
  insertTestUrlHostname,
  suspendTestUser,
  WEB_PROVENANCE,
} from '@voucha/test-helpers'
import { createRequest } from '@voucha/test-helpers/api/server'
import { createReferralProgramFixture } from '@voucha/test-helpers/entities/referral-programs'
import { issueTestOAuthTokens } from '@voucha/test-helpers/services/oauth-authorization-server/test-support'
import { describe, expect, it } from 'vitest'
import { createTestApiKey } from '@voucha/test-helpers/api-keys'

type Kind = 'api_key' | 'oauth'
type Body = Record<string, unknown>
type ToolResult = { isError?: boolean; structuredContent?: Body }

const KINDS = ['api_key', 'oauth'] as const satisfies readonly Kind[]
const READ = [
  'communities:read',
  'topics:read',
  'referral-links:read',
  'web-search:read',
  'reference-data:read',
] as const satisfies readonly ApiScope[]
const TOOLS = [
  'discover_communities',
  'discover_topics',
  'read_topic',
  'get_referral_links',
  'search_web',
  'read_reference_data',
]

function postMcp(token: string, body: unknown) {
  return createRequest()
    .post('/api/v1/mcp')
    .set('Content-Type', 'application/json')
    .set('Authorization', `Bearer ${token}`)
    .send(body as object)
}

const toolCall = (name: string, args: Body) => ({
  jsonrpc: '2.0',
  id: 1,
  method: 'tools/call',
  params: { name, arguments: args },
})

async function issueCredential(
  kind: Kind,
  user: PrivateUser,
  scopes: readonly ApiScope[],
): Promise<string> {
  if (kind === 'oauth') {
    return (await issueTestOAuthTokens(user, { scope: scopes.join(' ') })).access_token
  }
  const { rawKey } = await createTestApiKey(user.id, 'mcp', `Read ${createRandomString(6)}`, [
    ...scopes,
  ])
  return rawKey
}

async function callTool(token: string, name: string, args: Body = {}): Promise<ToolResult> {
  const response = await postMcp(token, toolCall(name, args)).expect(200)

  return (response.body as { result: ToolResult }).result
}

// The structured payload of a tool call that did not fail at the protocol level.
async function readTool(token: string, name: string, args: Body = {}): Promise<Body> {
  const result = await callTool(token, name, args)

  expect(result.isError).toBeUndefined()
  return result.structuredContent!
}

const resultIds = (page: Body) => (page['results'] as Array<{ id: string }>).map(row => row.id)

describe('trending, referral, search and reference-data read tools over MCP HTTP', () => {
  it.each(KINDS)('%s reads referral programs and links end to end', async kind => {
    const owner = await createTestUser()
    const program = await createReferralProgramFixture({ createdById: owner.id })
    const link = await createUserReferralLink(owner, WEB_PROVENANCE, {
      user_id: owner.id,
      referral_program_id: program.referralProgramId,
      url: `https://${program.hostname}/ref/${createRandomString(8)}`,
    })
    const token = await issueCredential(kind, owner, READ)

    const state = await readTool(
      token,
      'read_topic',
      optionArgs('details', {
        topic_id: program.referralProgramId,
      }),
    )
    const mine = await readTool(token, 'get_referral_links', {
      referral_program_id: program.referralProgramId,
    })
    const request = createRequest()
    await request.authenticateAs(owner)
    const rest = await request
      .get(`/api/v1/referral-links?referral_program_id=${program.referralProgramId}`)
      .expect(200)

    expect(state).toMatchObject({
      success: true,
      id: program.referralProgramId,
      topic_type: 'referral_program',
      disabled_at: null,
      enabled_at: expect.any(String),
    })
    expect(resultIds(mine)).toEqual([link.id])
    expect(mine).toEqual({ success: true, ...rest.body })
    expect(mine).toMatchObject({ page_info: { has_next_page: false } })
  })

  it.each(KINDS)('%s reads the trending lists and the reference data', async kind => {
    const user = await createTestUser()
    const token = await issueCredential(kind, user, READ)

    const communities = await readTool(
      token,
      'discover_communities',
      optionArgs('search', { sort: 'trending', limit: 1 }),
    )
    const programs = await readTool(
      token,
      'discover_topics',
      optionArgs('search', { sort: 'link_count', limit: 1 }),
    )
    const countries = await readTool(token, 'read_reference_data', optionArgs('countries', {}))
    const currencies = await readTool(
      token,
      'read_reference_data',
      optionArgs('currencies', { limit: 2 }),
    )
    const stats = await readTool(token, 'read_reference_data', optionArgs('platform_stats', {}))

    expect(communities).toMatchObject({ success: true, page_info: expect.any(Object) })
    expect(programs).toMatchObject({ success: true, page_info: expect.any(Object) })
    expect(countries).toMatchObject({
      success: true,
      results: expect.arrayContaining([expect.objectContaining({ code: 'US' })]),
    })
    expect(currencies).toMatchObject({ success: true, page_info: { has_next_page: true } })
    expect(stats).toMatchObject({ success: true, post_count: expect.any(Number) })
  })

  it.each(KINDS)('%s searches the crawled web and matches a page by its url', async kind => {
    const user = await createTestUser()
    const token = await issueCredential(kind, user, READ)
    const word = createRandomString(10).toLowerCase()
    const hostname = `e2e-web-${word}.example.com`
    const hostnameId = await insertTestUrlHostname({ hostname, is_crawlable: true })
    const urlId = await insertTestUrl({ url: `https://${hostname}/${word}`, hostnameId })

    const page = await readTool(token, 'search_web', { query: word })

    expect(page).toMatchObject({
      success: true,
      results: [{ url: { id: urlId }, match_type: 'url', snippet: null }],
    })
  })

  it.each(KINDS)(
    '%s lists the tools with their schemas and nothing without the scopes',
    async kind => {
      const user = await createTestUser()
      const listTools = async (token: string) => {
        const response = await postMcp(token, {
          jsonrpc: '2.0',
          id: 1,
          method: 'tools/list',
          params: {},
        }).expect(200)
        return (response.body as { result: { tools: Array<Body & { name: string }> } }).result.tools
      }

      const listed = (await listTools(await issueCredential(kind, user, READ))).filter(tool =>
        TOOLS.includes(tool.name),
      )
      const unrelated = await listTools(await issueCredential(kind, user, ['hostnames:read']))

      expect(listed.map(tool => tool.name).toSorted()).toEqual(TOOLS.toSorted())
      for (const tool of listed) {
        expect(tool).toMatchObject({
          annotations: { readOnlyHint: true },
          outputSchema: { type: 'object' },
        })
      }
      expect(unrelated.filter(tool => TOOLS.includes(tool.name))).toEqual([])
    },
  )

  it('oauth asks the client to step up when a call lacks the scope', async () => {
    const user = await createTestUser()
    const token = await issueCredential('oauth', user, ['reference-data:read'])

    const response = await postMcp(token, toolCall('search_web', { query: 'anything' })).expect(403)

    expect(response.headers['www-authenticate']).toContain('error="insufficient_scope"')
    expect(response.headers['www-authenticate']).toContain('web-search:read')
  })

  it('api_key keeps a call that lacks the scope in-band and returns no data', async () => {
    const user = await createTestUser()
    const token = await issueCredential('api_key', user, ['reference-data:read'])

    const response = await postMcp(token, toolCall('get_referral_links', {})).expect(200)

    expect(response.body).toMatchObject({ error: { code: -32600 } })
    expect(response.body).not.toHaveProperty('result')
  })

  it.each(KINDS)('%s is rejected once its owner is suspended', async kind => {
    const user = await createTestUser()
    const token = await issueCredential(kind, user, READ)
    await readTool(token, 'read_reference_data', optionArgs('countries', {}))
    await suspendTestUser(user.id)

    await postMcp(token, toolCall('read_reference_data', optionArgs('countries', {}))).expect(401)
  })
})
