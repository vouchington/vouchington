import type { handleStatelessMcpRequest } from '@vouchington/mcp-server/http'
import { profileMcpToolCall } from './request-query-profile.mts'

/** Keeps transport work in the HTTP request profile and profiles each tool in a multi-call batch. */
export function withMcpToolCallProfiles(
  handle: typeof handleStatelessMcpRequest,
): typeof handleStatelessMcpRequest {
  return options => {
    const { parsedBody, callTool } = options
    const messages = Array.isArray(parsedBody) ? parsedBody : [parsedBody]
    const toolCalls = messages.filter(
      message => (message as { method?: unknown } | null)?.method === 'tools/call',
    )
    if (toolCalls.length <= 1) return handle(options)

    return handle({
      ...options,
      callTool: (call, controls) => profileMcpToolCall(call.name, () => callTool(call, controls)),
    })
  }
}
