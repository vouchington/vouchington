import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import worker from '../index.mts'
import { configuredSessionKeys } from '../../test-helpers/session-keys.mts'
import {
  createContext,
  restoreGlobals,
  setupMemoryCaches,
} from '../../test-helpers/src/mock-env.mts'
import type { Env } from '../types.mts'

const MCP_PATHS = [
  '/api/v1/mcp',
  '/api/v1/admin/mcp',
  '/api/v1/community-moderation/mcp',
  '/api/v1/brand/mcp',
  '/api/v1/legal/mcp',
] as const

const WORKER_SECRET = 'worker-origin-secret'

describe('MCP Streamable HTTP external ingress', () => {
  beforeEach(() => {
    setupMemoryCaches()
  })

  afterEach(() => {
    restoreGlobals()
    vi.restoreAllMocks()
  })

  it.each(MCP_PATHS)(
    'does not mint or forward session cookies on unauthenticated OAuth discovery POST %s',
    async mcpPath => {
      let capturedRequest: Request | undefined
      const challenge = `Bearer resource_metadata="https://voucha.ai/.well-known/oauth-protected-resource${mcpPath}", error="missing_credential"`
      globalThis.fetch = vi.fn<VitestLooseMock>((request: Request): Promise<Response> => {
        capturedRequest = request
        return Promise.resolve(
          new Response(JSON.stringify({ message: 'Unauthorized' }), {
            status: 401,
            headers: {
              'content-type': 'application/json',
              'www-authenticate': challenge,
            },
          }),
        )
      }) as unknown as typeof fetch

      const env: Env = {
        ...configuredSessionKeys,
        PRODUCTION: 'true',
        BACKEND_ORIGIN: 'https://backend.example.com',
        WEB_ORIGIN: 'https://web.example.com',
        CF_WORKER_SECRET: WORKER_SECRET,
      }

      const response = await worker.fetch(
        new Request(`https://voucha.ai${mcpPath}`, {
          method: 'POST',
          headers: {
            'cf-connecting-ip': '203.0.113.10',
            'content-type': 'application/json',
            accept: 'application/json, text/event-stream',
            'user-agent': 'Voucha/1.0 CFNetwork/1498.700.2 Darwin/23.6.0',
          },
          body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize' }),
        }),
        env,
        createContext(env),
      )

      expect(response.status).toBe(401)
      expect(response.headers.get('www-authenticate')).toBe(challenge)
      expect(response.headers.get('set-cookie')).toBeNull()
      expect(capturedRequest?.headers.get('cookie')).toBeNull()
      expect(capturedRequest?.headers.get('x-cf-worker-secret')).toBe(WORKER_SECRET)
    },
  )

  it('strips caller-attached cookies and preserves Bearer auth on authenticated POST /api/v1/mcp', async () => {
    let capturedRequest: Request | undefined
    globalThis.fetch = vi.fn<VitestLooseMock>((request: Request): Promise<Response> => {
      capturedRequest = request
      return Promise.resolve(
        new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, result: { tools: [] } }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      )
    }) as unknown as typeof fetch

    const env: Env = {
      ...configuredSessionKeys,
      PRODUCTION: 'true',
      BACKEND_ORIGIN: 'https://backend.example.com',
      WEB_ORIGIN: 'https://web.example.com',
      CF_WORKER_SECRET: WORKER_SECRET,
    }

    const response = await worker.fetch(
      new Request('https://voucha.ai/api/v1/mcp', {
        method: 'POST',
        headers: {
          'cf-connecting-ip': '203.0.113.10',
          authorization: 'Bearer voucha_mcp_test_token',
          cookie: 'dt=browser-device; st=browser-session',
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
          'user-agent': 'Voucha/1.0 CFNetwork/1498.700.2 Darwin/23.6.0',
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
      }),
      env,
      createContext(env),
    )

    expect(response.status).toBe(200)
    expect(response.headers.get('set-cookie')).toBeNull()
    expect(capturedRequest?.headers.get('cookie')).toBeNull()
    expect(capturedRequest?.headers.get('authorization')).toBe('Bearer voucha_mcp_test_token')
    expect(capturedRequest?.headers.get('x-cf-worker-secret')).toBe(WORKER_SECRET)
  })
})
