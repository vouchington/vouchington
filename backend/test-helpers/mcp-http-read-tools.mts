import { expect } from 'vitest'
import type { ApiScope } from '../modules/scopes/index.mts'
import type { PrivateUser } from '../services/users/types.mts'
import { createTestApiKey } from './api-keys.mts'
import { createRequest } from './api/server.mts'
import { createRandomString } from './data.mts'
import { issueTestOAuthTokens } from './services/oauth-authorization-server/test-support.mts'

export type McpCredentialKind = 'api_key' | 'oauth'
export type McpBody = Record<string, unknown>
type ToolResult = { isError?: boolean; structuredContent?: McpBody }

export const MCP_CREDENTIAL_KINDS = [
  'api_key',
  'oauth',
] as const satisfies readonly McpCredentialKind[]

export function postMcp(token: string, body: unknown) {
  return createRequest()
    .post('/api/v1/mcp')
    .set('Content-Type', 'application/json')
    .set('Authorization', `Bearer ${token}`)
    .send(body as object)
}

export const toolCall = (name: string, args: McpBody) => ({
  jsonrpc: '2.0',
  id: 1,
  method: 'tools/call',
  params: { name, arguments: args },
})

export async function issueCredential(
  kind: McpCredentialKind,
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

// The structured payload of a tool call that did not fail at the protocol level.
export async function readTool(token: string, name: string, args: McpBody = {}): Promise<McpBody> {
  const response = await postMcp(token, toolCall(name, args)).expect(200)
  const result = (response.body as { result: ToolResult }).result

  expect(result.isError).toBeUndefined()
  return result.structuredContent!
}

export const resultIds = (page: McpBody) =>
  (page['results'] as Array<{ id: string }>).map(row => row.id)
