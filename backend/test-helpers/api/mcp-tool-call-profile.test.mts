import { EventEmitter } from 'node:events'
import type http from 'node:http'
import { describe, expect, it } from 'vitest'
import { createApp } from '@jongleberry/api-server'
import '../vitest.setup.request-query-profile.mts'
import { handleStatelessMcpRequest } from '@vouchington/mcp-server/http'
import { observeQueryProfile } from '../query-profiles.mts'
import { profileRequestQueries } from './request-query-profile.mts'
import { takeRequestQueryProfileViolations } from './request-query-profile-violations.mts'

const query = (annotation: string) => observeQueryProfile({ annotation, durationMs: 0 })
const probe = 'mcpToolCallProfileProbe'
const matcher = createApp()
matcher.route('/api/v1/mcp').post(() => {})

async function serve(parsedBody: unknown, preamble?: () => void) {
  const res = new EventEmitter()
  const response = await profileRequestQueries(
    { method: 'POST', url: '/api/v1/mcp', headers: {} } as http.IncomingMessage,
    res as unknown as http.ServerResponse,
    () => {
      preamble?.()
      return handleStatelessMcpRequest({
        serverInfo: { name: 'query-profile-test', version: '1.0.0' },
        request: new Request('http://localhost/api/v1/mcp', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json, text/event-stream',
          },
          body: JSON.stringify(parsedBody),
        }),
        parsedBody,
        listTools: () => [],
        callTool: async ({ name }) => {
          query(probe)
          await Promise.resolve()
          if (name === 'repeats') query(probe)
          return { content: [{ type: 'text', text: name }] }
        },
        rateLimitedCalls: new Map(),
        buildRateLimitedResult: () => ({ content: [], isError: true }),
      })
    },
    matcher,
  )
  res.emit('finish')
  return { response, violations: takeRequestQueryProfileViolations() }
}

const toolCall = (id: number, name: string) => ({
  jsonrpc: '2.0',
  id,
  method: 'tools/call',
  params: { name },
})

describe('MCP tool call query profiles', () => {
  it('profiles each tool call of a batch request as its own request', async () => {
    const { response, violations } = await serve([toolCall(1, 'first'), toolCall(2, 'second')])
    expect(await response.json()).toEqual(
      expect.arrayContaining([
        { jsonrpc: '2.0', id: 1, result: { content: [{ type: 'text', text: 'first' }] } },
        { jsonrpc: '2.0', id: 2, result: { content: [{ type: 'text', text: 'second' }] } },
      ]),
    )
    expect(violations).toEqual([])
  })

  it('still fails a repeat inside one tool call of a batch', async () => {
    const { violations } = await serve([toolCall(1, 'first'), toolCall(2, 'repeats')])
    expect(violations).toHaveLength(1)
    expect(violations[0]).toContain('tools/call repeats')
    expect(violations[0]).toContain(probe)
  })

  it.each([
    { kind: 'single request', body: toolCall(1, 'first') },
    {
      kind: 'mixed batch with one tool call',
      body: [toolCall(1, 'first'), { jsonrpc: '2.0', id: 2, method: 'tools/list' }],
    },
  ])('keeps a single tool call in the request profile for a $kind', async ({ body }) => {
    const { violations } = await serve(body, () => query(probe))
    expect(violations).toHaveLength(1)
    expect(violations[0]).toContain(probe)
    expect(violations[0]).not.toContain('tools/call')
  })
})
