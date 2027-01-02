import { runWithCredentialRequestContext } from '../modules/request-client-info/index.mts'
import { expect } from 'vitest'
import type { ApiScope } from '../modules/scopes/index.mts'
import { callMcpTool } from '../services/mcp-tools/call-tool.mts'
import { ALL_MCP_SERVER_CONFIGS } from '../services/mcp-tools/config.mts'
import type { BasicUser } from '../services/users/types.mts'
import { getRegisteredToolByName } from '../mcp/registry/index.mts'

type CredentialRequestOrigin = Parameters<typeof runWithCredentialRequestContext>[0]

export type McpContractCaller = BasicUser & {
  membership_plan: 'plus' | 'pro' | null
  // Present when MCP authentication admitted a suspended paying user.
  suspended?: boolean
}

const MCP_API_KEY_ORIGIN: CredentialRequestOrigin = {
  interface: 'mcp',
  credential: 'api_key',
  client: null,
  oauthClientId: null,
}

/**
 * Expects the tool's own function to throw an error with these fields. The call path reduces a
 * thrown error to one generic failure text, so the status, code and message are asserted here. The
 * function runs inside an MCP request context, which content provenance is read from.
 */
export const expectMcpToolFunctionThrows = (
  caller: McpContractCaller,
  name: string,
  args: Record<string, unknown>,
  expected: { status?: number; message?: string; code?: string },
) =>
  expect(
    runWithCredentialRequestContext(MCP_API_KEY_ORIGIN, () =>
      getRegisteredToolByName(name)!.function(caller)(args),
    ),
  ).rejects.toMatchObject(expected)

/**
 * Calls an audience-bound MCP tool through the real call path and expects it to be refused. Arguments
 * the tool's schema rejects throw an invalid-params error; a tool that throws itself becomes an
 * error result. Returns the message either way, so a test can tell which refused it.
 */
export async function callRejectedMcpTool(
  caller: McpContractCaller,
  name: string,
  args: Record<string, unknown>,
  scopes: readonly ApiScope[],
): Promise<string> {
  const outcome = await runWithCredentialRequestContext(MCP_API_KEY_ORIGIN, () =>
    callMcpTool(name, args, caller, scopes, mcpConfigForTool(name)),
  ).catch((err: unknown) => err)
  if (outcome instanceof Error) return outcome.message
  const result = outcome as Awaited<ReturnType<typeof callMcpTool>>
  expect(result.isError).toBe(true)
  const [block] = result.content as [{ type: 'text'; text: string }]
  return block.text
}

// A concurrent write test must accept either winner without assuming a successful tool result.
export function callMcpToolForOutcome(
  caller: McpContractCaller,
  name: string,
  args: Record<string, unknown>,
  scopes: readonly ApiScope[],
) {
  return runWithCredentialRequestContext(MCP_API_KEY_ORIGIN, () =>
    callMcpTool(name, args, caller, scopes, mcpConfigForTool(name)),
  )
}

/**
 * Calls an audience-bound MCP tool through the real call path, which checks the result against the
 * tool's published output schema. A result the schema rejects becomes an error result, so this
 * fails the test instead of returning. It also pins the text block to the structured content. The
 * call is an MCP API key one unless `origin` names the credential, such as an OAuth client.
 */
export async function callStructuredMcpTool(
  caller: McpContractCaller,
  name: string,
  args: Record<string, unknown>,
  scopes: readonly ApiScope[],
  origin: CredentialRequestOrigin = MCP_API_KEY_ORIGIN,
): Promise<Record<string, unknown>> {
  const result = await runWithCredentialRequestContext(origin, () =>
    callMcpTool(name, args, caller, scopes, mcpConfigForTool(name)),
  )
  expect(result.isError).toBeUndefined()
  const [block] = result.content as [{ type: 'text'; text: string }]
  expect(result.structuredContent).toEqual(JSON.parse(block.text))
  return result.structuredContent as Record<string, unknown>
}

/** The closed arguments envelope of a merged tool call; a null option names a tool without one. */
export function optionArgs(option: string | null, args: Record<string, unknown> = {}) {
  return option === null ? args : { option, arguments: args }
}

function mcpConfigForTool(name: string) {
  const audience = getRegisteredToolByName(name)?.meta?.audience
  const config = ALL_MCP_SERVER_CONFIGS.find(candidate => candidate.audience === audience)
  if (!config) throw new Error(`No MCP audience for test tool: ${name}`)
  return config
}
