import createHttpError from 'http-errors'
import {
  COPYRIGHT_EMAIL_RECOMMENDATION_UNAVAILABLE,
  COPYRIGHT_EMAIL_THREAD_CHANGED,
  POSTING_COOLDOWN,
  POST_WRITE_SERIALIZATION_CONFLICT,
} from '@modules/on-error/error-codes'
import { throwPostWriteSerializationConflict } from '@modules/utils/serialization-conflict'
import { createTestUser } from '@voucha/test-helpers'
import { ALL_TOOLS } from '@voucha/mcp/registry/index'
import type { ToolInvocationContext } from '@services/openai-agents/tool-types'
import type { PrivateUser } from '@services/users/types'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { sentryCaptureExceptionMock } from '../../test-helpers/vitest.setup.sentry-mock.mts'
import {
  McpToolOutputMismatchError,
  MAX_MCP_TOOL_RESULT_BYTES,
  MAX_MCP_TOOL_RESULT_VISITS,
} from '@vouchington/mcp-server/results'
import { ManageEntityInputError } from '@vouchington/mcp-server/tools'
import { callMcpTool } from './call-tool.mts'
import { optionArgs } from '../../test-helpers/mcp-tool-contract.mts'
import { USER_MCP_SERVER_CONFIG } from './config.mts'

const MCP_TOOL_RESULT_TOO_LARGE_TEXT =
  'The tool result is too large to return. Narrow the query or lower the limit, then try again.'

const TOOL_NAME = 'discover_topics'

function stubToolFunction(
  run: (args: unknown, context?: ToolInvocationContext) => Promise<unknown>,
  toolName = TOOL_NAME,
) {
  const tool = ALL_TOOLS.find(candidate => candidate.schema.name === toolName)
  if (!tool) throw new Error(`Expected ${toolName} tool`)
  vi.spyOn(tool, 'function').mockReturnValue(run)
}

// Every MCP tool declares an output schema, so the text-only path is reached by removing the schema
// from one tool for the length of a test; `restoreOutputSchemas` puts it back.
const restoreSchemaCallbacks: Array<() => void> = []

function makeTextOnly(toolName = TOOL_NAME) {
  const tool = ALL_TOOLS.find(candidate => candidate.schema.name === toolName)
  if (!tool) throw new Error(`Expected ${toolName} tool`)
  const original = tool.meta
  if (!original?.outputSchema) return
  tool.meta = { ...original, outputSchema: undefined }
  restoreSchemaCallbacks.push(() => {
    tool.meta = original
  })
}

function restoreOutputSchemas() {
  for (const restore of restoreSchemaCallbacks.splice(0)) restore()
}

describe('callMcpTool result errors', () => {
  let user: PrivateUser & { membership_plan: null }

  beforeAll(async () => {
    user = { ...(await createTestUser()), membership_plan: null }
  })

  beforeEach(() => {
    makeTextOnly()
  })

  afterEach(() => {
    vi.restoreAllMocks()
    restoreOutputSchemas()
  })

  const call = () =>
    callMcpTool(TOOL_NAME, optionArgs('search'), user, ['topics:read'], USER_MCP_SERVER_CONFIG)

  it.each([
    ['byte', () => ({ value: 'x'.repeat(MAX_MCP_TOOL_RESULT_BYTES + 1) })],
    [
      'traversal',
      () =>
        Object.fromEntries(
          Array.from({ length: MAX_MCP_TOOL_RESULT_VISITS }, (_, index) => [index, undefined]),
        ),
    ],
  ])('asks the caller to narrow a result over the %s limit', async (_limit, result) => {
    stubToolFunction(() => Promise.resolve(result()))

    await expect(call()).resolves.toEqual({
      isError: true,
      content: [{ type: 'text', text: MCP_TOOL_RESULT_TOO_LARGE_TEXT }],
    })
    expect(sentryCaptureExceptionMock).not.toHaveBeenCalled()
  })

  it('counts the escaping of the text block toward the bound for a text-only tool too', async () => {
    // Each quote is 2 bytes in the JSON and 4 once that JSON sits inside the text block, so the
    // JSON alone fits the bound and only the assembled response does not.
    const value = '"'.repeat(MAX_MCP_TOOL_RESULT_BYTES * 0.3)
    stubToolFunction(() => Promise.resolve({ value }))

    await expect(call()).resolves.toEqual({
      isError: true,
      content: [{ type: 'text', text: MCP_TOOL_RESULT_TOO_LARGE_TEXT }],
    })
    expect(sentryCaptureExceptionMock).not.toHaveBeenCalled()
  })

  it.each([
    [403, 'FORBIDDEN'],
    [404, 'NOT_FOUND'],
    [409, 'CONFLICT'],
    [422, 'INVALID_INPUT'],
  ] as const)(
    'returns a non-retryable %s domain error without reporting it',
    async (status, code) => {
      stubToolFunction(() => Promise.reject(createHttpError(status, 'Domain guard refused action')))
      const result = await call()
      expect(result.isError).toBe(true)
      expect(JSON.parse((result.content[0] as { text: string }).text)).toEqual({
        error: { status, code, message: 'Domain guard refused action', retryable: false },
      })
      expect(sentryCaptureExceptionMock).not.toHaveBeenCalled()
    },
  )

  it('returns the package input error as a non-retryable 422 domain error', async () => {
    stubToolFunction(() => Promise.reject(new ManageEntityInputError('id is required for update')))
    const result = await call()
    expect(result.isError).toBe(true)
    expect(JSON.parse((result.content[0] as { text: string }).text)).toEqual({
      error: {
        status: 422,
        code: 'INVALID_INPUT',
        message: 'id is required for update',
        retryable: false,
      },
    })
    expect(sentryCaptureExceptionMock).not.toHaveBeenCalled()
  })

  it('returns post serialization conflicts as retryable MCP errors', async () => {
    stubToolFunction(async () => {
      throwPostWriteSerializationConflict(
        Object.assign(new Error('serialization failure'), { code: '40001' }),
      )
    })
    const result = await call()
    expect(result.isError).toBe(true)
    expect(JSON.parse((result.content[0] as { text: string }).text).error).toMatchObject({
      status: 409,
      code: POST_WRITE_SERIALIZATION_CONFLICT,
      retryable: true,
    })
    expect(sentryCaptureExceptionMock).not.toHaveBeenCalled()
  })

  it.each([
    [409, COPYRIGHT_EMAIL_THREAD_CHANGED, undefined],
    [422, COPYRIGHT_EMAIL_RECOMMENDATION_UNAVAILABLE, undefined],
    [429, POSTING_COOLDOWN, 420],
  ] as const)('preserves domain errors for %i %s', async (status, code, retryAfterSeconds) => {
    const error = createHttpError(status, 'Domain error', { code, retryAfterSeconds })
    stubToolFunction(() => Promise.reject(error))
    const result = await call()
    expect(result.isError).toBe(true)
    expect(JSON.parse((result.content[0] as { text: string }).text).error).toMatchObject({
      status,
      code,
      retryable: retryAfterSeconds !== undefined,
      ...(retryAfterSeconds === undefined ? {} : { retryAfterSeconds }),
    })
  })

  it('reports other tool failures with the generic message', async () => {
    const failure = new RangeError('limit must be between 1 and 100')
    stubToolFunction(() => Promise.reject(failure))

    await expect(call()).resolves.toEqual({
      isError: true,
      content: [{ type: 'text', text: 'Tool execution failed. Please try again.' }],
    })
    expect(sentryCaptureExceptionMock).toHaveBeenCalledOnce()
    expect(sentryCaptureExceptionMock.mock.calls[0]?.[0]).toBe(failure)
  })

  it('passes only the verified MCP invocation context to the returned callable', async () => {
    const received: ToolInvocationContext[] = []
    stubToolFunction(async (_args, invocationContext) => {
      if (invocationContext) received.push(invocationContext)
      return {}
    })

    await callMcpTool(
      TOOL_NAME,
      optionArgs('search'),
      user,
      ['topics:read'],
      USER_MCP_SERVER_CONFIG,
    )

    expect(received).toEqual([{ credentialOwnerId: user.id, grantedScopes: ['topics:read'] }])
  })
})

// get_my_cards keeps its output schema; discover_topics is made text-only where a test needs one.
describe('callMcpTool structured output', () => {
  const STRUCTURED_TOOL = 'get_my_cards'
  const GENERIC_FAILURE = 'Tool execution failed. Please try again.'
  let user: PrivateUser & { membership_plan: null }

  beforeAll(async () => {
    user = { ...(await createTestUser()), membership_plan: null }
  })

  afterEach(() => {
    vi.restoreAllMocks()
    restoreOutputSchemas()
  })

  const page = (pageInfo: Record<string, unknown> = {}) => ({
    success: true,
    result: {
      results: [],
      page_info: { has_next_page: false, start_cursor: null, end_cursor: null, ...pageInfo },
    },
  })
  const callStructured = () =>
    callMcpTool(STRUCTURED_TOOL, {}, user, ['cards:read'], USER_MCP_SERVER_CONFIG)
  const callPlain = () => {
    makeTextOnly()
    return callMcpTool(
      TOOL_NAME,
      optionArgs('search'),
      user,
      ['topics:read'],
      USER_MCP_SERVER_CONFIG,
    )
  }

  it('returns structured content equal to the JSON in the text block', async () => {
    stubToolFunction(() => Promise.resolve(page({ end_cursor: 'abc' })), STRUCTURED_TOOL)

    const result = await callStructured()

    const [block] = result.content as [{ type: 'text'; text: string }]
    expect(result.isError).toBeUndefined()
    expect(result.structuredContent).toEqual(page({ end_cursor: 'abc' }))
    expect(result.structuredContent).toEqual(JSON.parse(block.text))
  })

  it('checks the JSON the client receives, not the in-memory value', async () => {
    // JSON drops an undefined property, so this passes additionalProperties: false on the wire.
    stubToolFunction(() => Promise.resolve(page({ dropped: undefined })), STRUCTURED_TOOL)

    const result = await callStructured()

    expect(result.isError).toBeUndefined()
    expect(result.structuredContent).toEqual(page())
  })

  it('reports a result that breaks its output schema and returns the generic failure', async () => {
    stubToolFunction(
      () => Promise.resolve(page({ has_next_page: 'secret-value-123' })),
      STRUCTURED_TOOL,
    )

    await expect(callStructured()).resolves.toEqual({
      isError: true,
      content: [{ type: 'text', text: GENERIC_FAILURE }],
    })
    expect(sentryCaptureExceptionMock).toHaveBeenCalledOnce()
    expect(sentryCaptureExceptionMock.mock.calls[0]?.[0]).toBeInstanceOf(McpToolOutputMismatchError)
  })

  it('never returns structured content for a result that is not an object', async () => {
    stubToolFunction(() => Promise.resolve('not an object'), STRUCTURED_TOOL)

    const result = await callStructured()

    expect(result).toEqual({ isError: true, content: [{ type: 'text', text: GENERIC_FAILURE }] })
    expect(sentryCaptureExceptionMock).toHaveBeenCalledOnce()
  })

  it('bounds the whole response, which carries the JSON twice', async () => {
    // Over half the bound, so the two copies cannot fit; a tool without a schema still can.
    const cursor = 'x'.repeat(MAX_MCP_TOOL_RESULT_BYTES * 0.6)
    stubToolFunction(() => Promise.resolve(page({ end_cursor: cursor })), STRUCTURED_TOOL)
    stubToolFunction(() => Promise.resolve(page({ end_cursor: cursor })))

    await expect(callStructured()).resolves.toEqual({
      isError: true,
      content: [{ type: 'text', text: MCP_TOOL_RESULT_TOO_LARGE_TEXT }],
    })
    const plain = await callPlain()
    expect(plain.isError).toBeUndefined()
    expect(plain.structuredContent).toBeUndefined()
    expect(sentryCaptureExceptionMock).not.toHaveBeenCalled()
  })

  it('counts the escaping of the text block toward the whole-response bound', async () => {
    // Each quote is 2 bytes in the JSON and 4 once that JSON sits inside the text block, so this
    // passes the half-bound check on the JSON alone and only the final response check rejects it.
    const cursor = '"'.repeat(MAX_MCP_TOOL_RESULT_BYTES * 0.2)
    stubToolFunction(() => Promise.resolve(page({ end_cursor: cursor })), STRUCTURED_TOOL)

    await expect(callStructured()).resolves.toEqual({
      isError: true,
      content: [{ type: 'text', text: MCP_TOOL_RESULT_TOO_LARGE_TEXT }],
    })
    expect(sentryCaptureExceptionMock).not.toHaveBeenCalled()
  })
})
