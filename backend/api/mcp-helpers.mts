import { runWithCredentialRequestContext } from '@modules/request-client-info'
import type { Context } from '@jongleberry/api-server'
import { hasScopeAudience, withScopePrerequisites } from '@modules/scopes'
import {
  authenticateMcpBearer,
  buildMcpBearerChallenge,
  buildMcpContextUser,
  exceedsMcpAuditBatchLimit,
  findMcpStepUpScopes,
  handleMcpHttpRequest,
  planMcpCalls,
  resolveCopyrightUserTargetsForAudit,
  ALL_MCP_SERVER_CONFIGS,
  type McpCallAuditOutcome,
  type McpServerConfig,
  type McpHttpResponse,
} from '@services/mcp-tools'
import { checkRouteRateLimit } from '@services/route-rate-limits'
import { isAdminUser, isModerationStaff } from '@services/users'
import { isCopyrightMcpDecisionToolsEnabled } from '@services/copyright-notices/config'
import { startMcpRequestAudit, unreadMcpCall } from './mcp-audit-helpers.mts'
import { chargeMcpToolCalls } from './mcp-route-rate-limit-helpers.mts'
import { validateRequestContract } from './response-helpers.mts'
import { startMcpUsageMeter, type McpUsageMeter } from './mcp-usage-helpers.mts'

// Stateless MCP Streamable HTTP for every mounted MCP route. Auth is a bearer credential (OAuth
// access token or API key on key-enabled routes); cookies are never read. Each route emits its
// response itself so OpenAPI discovery attributes it to that route.
//
// Each `tools/call` also charges the per-route bucket of its REST twin so REST and MCP share one
// budget; refused calls answer in-band and are audited as rate limited without running. Every
// verified call is audited before running with a shared correlation id.
export async function dispatchMcpRequest(
  ctx: Context,
  audience: McpServerConfig['audience'],
): Promise<McpHttpResponse> {
  const config = ALL_MCP_SERVER_CONFIGS.find(server => server.audience === audience)
  if (!config) throw new Error(`MCP audience is not mounted: ${audience}`)
  ctx.assert(ctx.request.is('json'), 415, 'Invalid Content-Type')
  const authentication = await authenticateMcpBearer(ctx.req.headers.authorization, config)
  if (authentication.status !== 'authenticated') {
    const routeLimit = await checkRouteRateLimit(`POST:${config.routePath}`, { ip: ctx.ip }, null)
    if (routeLimit.limited) {
      ctx.set('Retry-After', String(routeLimit.retryAfterSeconds))
      ctx.throw(429, 'Rate limit exceeded')
    }
    const error = authentication.status === 'missing' ? 'missing_credential' : 'invalid_token'
    ctx.set('WWW-Authenticate', buildMcpBearerChallenge(config, { error }))
    ctx.throw(401, 'Unauthorized')
  }
  return runWithCredentialRequestContext(
    authentication.credential === 'oauth'
      ? {
          interface: 'mcp',
          credential: 'oauth',
          client: null,
          oauthClientId: authentication.oauthClientRowId,
        }
      : { interface: 'mcp', credential: 'api_key', client: null, oauthClientId: null },
    async () => {
      const { owner, scopes } = authentication
      const audit = startMcpRequestAudit(ctx, config, {
        ownerId: owner.id,
        credential: authentication,
      })
      // Registered before any rejection below so every outcome of a verified credential is metered.
      const usage = startMcpUsageMeter(ctx, config, authentication)
      const staffAudience = config.audience === 'admin' || config.audience === 'legal'
      if (
        staffAudience &&
        !(config.audience === 'admin' ? isModerationStaff(owner) : isAdminUser(owner))
      ) {
        await recordRejectedCall(usage.toolCalls, audit, 'role_denied')
        ctx.throw(403, 'Forbidden')
      }
      if (staffAudience && !hasScopeAudience(scopes, config.audience)) {
        await recordRejectedCall(usage.toolCalls, audit, 'insufficient_scope')
        ctx.set(
          'WWW-Authenticate',
          buildMcpBearerChallenge(config, {
            error: 'insufficient_scope',
            scopes: withScopePrerequisites([
              config.audience === 'legal' ? 'copyright-notices:read' : 'mcp.admin:read',
            ]),
          }),
        )
        ctx.throw(403, 'Insufficient scope')
      }

      const rateLimitIdentities = { ip: ctx.ip, ...authentication.rateLimitIdentity }
      const rateLimitResult = await checkRouteRateLimit(
        `POST:${config.routePath}`,
        rateLimitIdentities,
        owner,
      )
      if (rateLimitResult.limited) {
        await recordRejectedCall(usage.toolCalls, audit, 'rate_limited')
        ctx.set('Retry-After', String(rateLimitResult.retryAfterSeconds))
        ctx.throw(429, 'Rate limit exceeded')
      }
      // The outcome-based usage quota: it counts the requests the API served, not every attempt.
      const quotaCheck = await usage.checkQuota()
      if (quotaCheck.limited) {
        await recordRejectedCall(usage.toolCalls, audit, 'rate_limited')
        ctx.set('Retry-After', String(quotaCheck.retryAfterSeconds))
        ctx.throw(429, 'Usage quota exceeded')
      }

      const parsedBody = await readBody(ctx, audit, usage.toolCalls)
      // The HTTP carrier is open; the MCP SDK still owns JSON-RPC and tool validation.
      validateRequestContract(ctx, `POST:${config.routePath}`, { body: parsedBody })
      const user = buildMcpContextUser(owner, authentication.suspended)
      const copyrightDecisionToolsEnabled =
        config.audience === 'legal' ? await isCopyrightMcpDecisionToolsEnabled() : false
      // Bounds the audit rows and the route charges one request can spend.
      if (exceedsMcpAuditBatchLimit(parsedBody)) {
        await recordRejectedCall(usage.toolCalls, audit, 'invalid_request')
        ctx.throw(413, 'Too many JSON-RPC messages')
      }
      const plan = planMcpCalls(parsedBody, user, scopes, config, copyrightDecisionToolsEnabled)
      // Only OAuth clients can step up, so an API key keeps the in-band JSON-RPC scope error. A
      // request that must step up runs nothing, so it is audited but charges no route.
      const stepUpScopes =
        authentication.credential === 'oauth'
          ? findMcpStepUpScopes(parsedBody, user, scopes, config, copyrightDecisionToolsEnabled)
          : null
      const { events, rateLimitedCalls } = await chargeMcpToolCalls(
        stepUpScopes ? { ...plan, charges: [] } : plan,
        { identities: rateLimitIdentities, owner },
      )
      await resolveCopyrightUserTargetsForAudit(parsedBody, events)
      usage.recordPlannedEvents(events)
      const messages = Array.isArray(parsedBody) ? parsedBody : [parsedBody]
      usage.toolCalls.recordCalls(events, messages, stepUpScopes === null)
      await audit.record(events)
      if (stepUpScopes) {
        ctx.set(
          'WWW-Authenticate',
          buildMcpBearerChallenge(config, { error: 'insufficient_scope', scopes: stepUpScopes }),
        )
        ctx.throw(403, 'Insufficient scope')
      }

      return handleMcpHttpRequest({
        user,
        permissions: scopes,
        request: new Request(`http://localhost${config.routePath}`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json, text/event-stream',
          },
          body: JSON.stringify(parsedBody),
        }),
        parsedBody,
        config,
        copyrightDecisionToolsEnabled,
        clientIp: ctx.ip,
        rateLimitedCalls,
        onToolError: audit.recordToolError,
        onToolCallSettled: (messageIndex, settlement) =>
          usage.toolCalls.settleDispatchedCall(messageIndex, settlement),
        onToolRateLimited: async (toolName, messageIndex, option) => {
          usage.markRateLimited(messageIndex)
          await audit.recordToolRateLimit(toolName, option)
        },
      })
    },
  )
}

// An unreadable or oversized body is still a call from a verified principal, so it is audited
// before its own error goes back.
async function readBody(
  ctx: Context,
  audit: ReturnType<typeof startMcpRequestAudit>,
  toolCalls: McpUsageMeter['toolCalls'],
): Promise<unknown> {
  try {
    return await ctx.request.json('1mb')
  } catch (err) {
    await recordRejectedCall(toolCalls, audit, 'invalid_request')
    throw err
  }
}

function recordRejectedCall(
  toolCalls: McpUsageMeter['toolCalls'],
  audit: ReturnType<typeof startMcpRequestAudit>,
  outcome: McpCallAuditOutcome,
): Promise<void> {
  const events = [unreadMcpCall(outcome)]
  toolCalls.recordCalls(events, [], false)
  return audit.record(events)
}

export function rejectMcpMethod(ctx: Context): never {
  ctx.set('Allow', 'POST')
  ctx.throw(405, 'Method Not Allowed')
}
