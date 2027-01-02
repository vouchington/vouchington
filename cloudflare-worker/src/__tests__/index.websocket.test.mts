import { describe, expect, it, vi } from 'vitest'

import worker from '../index.mts'

import { createContext } from '../../test-helpers/src/mock-env.mts'
import {
  installWebSocketHandlingHooks,
  makeMockWebSocket,
  type MockWebSocketLike,
} from '../../test-helpers/src/mock-websocket.mts'

import type { Env } from '../types.mts'
import { logger } from '@ts-shared/utils/logger'

describe('WebSocket handling', () => {
  installWebSocketHandlingHooks()

  it('returns 502 when WebSocket origin does not return a webSocket', async () => {
    const clientWs = makeMockWebSocket()
    const serverWs = makeMockWebSocket()
    ;(globalThis as any).WebSocketPair = function (this: Record<number, MockWebSocketLike>) {
      this[0] = clientWs
      this[1] = serverWs
    }
    globalThis.fetch = vi
      .fn<() => unknown>()
      .mockResolvedValue(
        new Response('not a websocket', { status: 200 }),
      ) as unknown as typeof fetch

    const env: Env = {
      BACKEND_ORIGIN: 'https://backend.example.com',
      WEB_ORIGIN: 'http://localhost:3000',
      DEV_WEBSOCKET_PROXY: 'true',
    }

    const response = await worker.fetch(
      new Request('https://voucha.ai/_next/hmr', {
        headers: { Upgrade: 'websocket' },
      }),
      env,
      createContext(env),
    )

    expect(response.status).toBe(502)
  })

  it('returns 502 when WebSocket origin fetch fails', async () => {
    const errorSpy = vi.spyOn(logger, 'error').mockImplementation(() => {})
    globalThis.fetch = vi.fn<VitestLooseMock>(() =>
      Promise.reject(new Error('origin unavailable')),
    ) as unknown as typeof fetch

    const env: Env = {
      BACKEND_ORIGIN: 'https://backend.example.com',
      WEB_ORIGIN: 'http://localhost:3000',
      DEV_WEBSOCKET_PROXY: 'true',
    }

    const response = await worker.fetch(
      new Request('https://voucha.ai/_next/hmr', {
        headers: { Upgrade: 'websocket' },
      }),
      env,
      createContext(env),
    )

    expect(response.status).toBe(502)
    expect(errorSpy).toHaveBeenCalledWith('WebSocket origin fetch failed', {
      err: expect.objectContaining({ message: 'origin unavailable' }),
    })
  })

  it('returns 400 for WebSocket when WEB_ORIGIN is not configured', async () => {
    globalThis.fetch = vi.fn<VitestLooseMock>() as unknown as typeof fetch

    const env: Env = {
      BACKEND_ORIGIN: 'https://backend.example.com',
      DEV_WEBSOCKET_PROXY: 'true',
      // WEB_ORIGIN intentionally omitted
    }

    const response = await worker.fetch(
      new Request('https://voucha.ai/_next/hmr', {
        headers: { Upgrade: 'websocket' },
      }),
      env,
      createContext(env),
    )

    expect(response.status).toBe(400)
    expect(globalThis.fetch).not.toHaveBeenCalled()
  })

  it('returns 400 for WebSocket when DEV_WEBSOCKET_PROXY is not set (staging/production)', async () => {
    globalThis.fetch = vi.fn<VitestLooseMock>() as unknown as typeof fetch

    const env: Env = {
      BACKEND_ORIGIN: 'https://backend.example.com',
      WEB_ORIGIN: 'http://localhost:3000',
      // DEV_WEBSOCKET_PROXY intentionally omitted
    }

    const response = await worker.fetch(
      new Request('https://voucha.ai/_next/hmr', {
        headers: { Upgrade: 'websocket' },
      }),
      env,
      createContext(env),
    )

    expect(response.status).toBe(400)
    expect(globalThis.fetch).not.toHaveBeenCalled()
  })

  it('returns 400 for WebSocket when DEV_WEBSOCKET_PROXY is set to a non-"true" value', async () => {
    globalThis.fetch = vi.fn<VitestLooseMock>() as unknown as typeof fetch

    const env: Env = {
      BACKEND_ORIGIN: 'https://backend.example.com',
      WEB_ORIGIN: 'http://localhost:3000',
      DEV_WEBSOCKET_PROXY: 'false',
    }

    const response = await worker.fetch(
      new Request('https://voucha.ai/_next/hmr', {
        headers: { Upgrade: 'websocket' },
      }),
      env,
      createContext(env),
    )

    expect(response.status).toBe(400)
    expect(globalThis.fetch).not.toHaveBeenCalled()
  })

  it('returns 400 for WebSocket upgrade on non-HMR path even with DEV_WEBSOCKET_PROXY', async () => {
    globalThis.fetch = vi.fn<VitestLooseMock>() as unknown as typeof fetch

    const env: Env = {
      BACKEND_ORIGIN: 'https://backend.example.com',
      WEB_ORIGIN: 'http://localhost:3000',
      DEV_WEBSOCKET_PROXY: 'true',
    }

    const response = await worker.fetch(
      new Request('https://voucha.ai/some-other-path', {
        headers: { Upgrade: 'websocket' },
      }),
      env,
      createContext(env),
    )

    expect(response.status).toBe(400)
    expect(globalThis.fetch).not.toHaveBeenCalled()
  })
})
