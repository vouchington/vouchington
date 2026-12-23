import { beforeAll, describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import { createTestUser, createTestMembership } from '@voucha/test-helpers'
import {
  issueTestOAuthTokensForClient,
  createTestPendingOAuthAuthorization,
} from '@voucha/test-helpers/services/oauth-authorization-server/test-support'
import { listScopesForAudience } from '@modules/scopes'
import { ALL_TOOLS } from '@voucha/mcp/registry/index'
import { validateOAuthAccessToken } from '@services/oauth-authorization-server/access-tokens'
import { getOAuthResourceMetadataUrl } from '@services/oauth-authorization-server/resources'
import { useCopyrightMcpDecisionTools } from '@voucha/test-helpers/copyright-mcp-write-fixtures'
import { readTestMcpCallAuditEvents } from '@voucha/test-helpers/entities/mcp-call-audit'
import { ALL_MCP_SERVER_CONFIGS, type McpServerConfig } from './config.mts'
import { createTestApiKey } from '@voucha/test-helpers/api-keys'

const list = { jsonrpc: '2.0', id: 1, method: 'tools/list' }
function post(config: McpServerConfig, token: string, body: object | string = list) {
  return createRequest()
    .post(config.routePath)
    .set('Content-Type', 'application/json')
    .set('Authorization', `Bearer ${token}`)
    .send(body)
}
const foreignPairs = ALL_MCP_SERVER_CONFIGS.flatMap(source =>
  ALL_MCP_SERVER_CONFIGS.filter(target => target.audience !== source.audience).map(target => ({
    source,
    target,
  })),
)

describe('MCP server audience isolation through HTTP', () => {
  useCopyrightMcpDecisionTools()
  let user: Awaited<ReturnType<typeof createTestUser>>
  const tokens = new Map<string, string>()
  const keys = new Map<string, string>()
  beforeAll(async () => {
    user = await createTestUser({ administrator: true })
    await createTestMembership({ user_id: user.id, plan: 'plus' })
    for (const config of ALL_MCP_SERVER_CONFIGS) {
      const scopes = listScopesForAudience(config.audience, 'oauth')
      const issued = await issueTestOAuthTokensForClient(user, {
        audience: config.audience,
        scope: scopes.join(' '),
      })
      tokens.set(config.audience, issued.tokens.access_token)
      if (config.acceptsApiKeys) {
        const { rawKey } = await createTestApiKey(user.id, 'mcp', 'Audience isolation', scopes)
        keys.set(config.audience, rawKey)
      }
    }
  })

  it.each(ALL_MCP_SERVER_CONFIGS)(
    '$audience lists exactly its own eligible tools and audits its audience',
    async config => {
      const response = await post(config, tokens.get(config.audience)!).expect(200)
      expect(response.body.result.tools.map((tool: { name: string }) => tool.name)).toEqual(
        ALL_TOOLS.filter(tool => tool.meta?.audience === config.audience).map(
          tool => tool.schema.name,
        ),
      )
      const correlation = response.headers['x-correlation-id']
      expect(correlation).toBeDefined()
      expect(
        (await readTestMcpCallAuditEvents(user.id)).filter(
          row => row.correlation_id === correlation,
        ),
      ).toEqual([
        expect.objectContaining({
          audience: config.audience,
          jsonrpc_method: 'tools/list',
          outcome: 'accepted',
        }),
      ])
    },
  )

  it.each(ALL_MCP_SERVER_CONFIGS)(
    '$audience audits authenticated requests rejected before JSON parsing completes',
    async config => {
      const response = await post(config, tokens.get(config.audience)!, '{').expect(400)
      const correlation = response.headers['x-correlation-id']
      const rows = await readTestMcpCallAuditEvents(user.id)
      expect(rows.filter(row => row.correlation_id === correlation)).toMatchObject([
        { audience: config.audience, jsonrpc_method: null, outcome: 'invalid_request' },
      ])
    },
  )

  it.each(foreignPairs)(
    '$source.audience token is rejected by $target.audience',
    async ({ source, target }) => {
      const token = tokens.get(source.audience)!
      const response = await post(target, token).expect(401)
      expect(response.headers['www-authenticate']).toContain('error="invalid_token"')
      expect(response.headers['www-authenticate']).toContain(
        getOAuthResourceMetadataUrl(target.audience),
      )
      expect(await validateOAuthAccessToken(token, target.audience)).toBeNull()
    },
  )

  it.each(foreignPairs)(
    '$target.audience treats $source.audience tools as unknown',
    async ({ source, target }) => {
      const name = ALL_TOOLS.find(tool => tool.meta?.audience === source.audience)!.schema.name
      const response = await post(target, tokens.get(target.audience)!, {
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name, arguments: {} },
      }).expect(200)
      const unknown = 'audience_isolation_unknown'
      const missing = await post(target, tokens.get(target.audience)!, {
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: unknown, arguments: {} },
      }).expect(200)
      expect(missing.body.error.code).toBe(-32601)
      expect(response.body.error).toEqual({
        ...missing.body.error,
        message: missing.body.error.message.replace(unknown, name),
      })
      expect(response.headers['www-authenticate']).toBeUndefined()
    },
  )

  it.each(
    ALL_MCP_SERVER_CONFIGS.flatMap(source =>
      ALL_MCP_SERVER_CONFIGS.filter(target => target.audience !== source.audience).map(target => ({
        source,
        target,
      })),
    ),
  )(
    '$target.audience rejects foreign $source.audience scopes at authorization',
    async ({ source, target }) => {
      const scope = listScopesForAudience(source.audience, 'oauth').find(candidateScope =>
        candidateScope.endsWith(':read'),
      )!
      await expect(
        createTestPendingOAuthAuthorization(user, { audience: target.audience, scope }),
      ).rejects.toMatchObject({ code: 'invalid_scope' })
    },
  )

  it.each(['user', 'community_moderation'] as const)(
    '%s keys authenticate only on their own member server',
    async audience => {
      for (const target of ALL_MCP_SERVER_CONFIGS) {
        const response = await post(target, keys.get(audience)!)
        expect(response.status).toBe(target.audience === audience ? 200 : 401)
      }
    },
  )

  it.each(
    ALL_MCP_SERVER_CONFIGS.filter(config =>
      ['brand', 'community_moderation', 'legal'].includes(config.audience),
    ),
  )('$audience preserves stateless notifications and method rejection', async config => {
    for (const method of ['get', 'delete'] as const) {
      const response = await createRequest()[method](config.routePath).expect(405)
      expect(response.headers.allow).toBe('POST')
    }
    const notification = await post(config, tokens.get(config.audience)!, {
      jsonrpc: '2.0',
      method: 'notifications/initialized',
    }).expect(202)
    expect(notification.text).toBe('')
    expect(notification.headers['content-type']).toBeUndefined()
  })

  it('publishes brand topic-claim scopes and rejects an anonymous brand call', async () => {
    const brand = ALL_MCP_SERVER_CONFIGS.find(config => config.audience === 'brand')!
    await createRequest().post(brand.routePath).send(list).expect(401)
    const metadata = new URL(getOAuthResourceMetadataUrl('brand')).pathname
    const response = await createRequest().get(metadata).expect(200)
    expect(response.body.scopes_supported).toEqual(['topic-claims:read', 'topic-claims:write'])
  })
})
