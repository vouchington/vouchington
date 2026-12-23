import { afterEach, describe, expect, it, vi } from 'vitest'

import worker from '../index.mts'

import { createContext } from '../../test-helpers/src/mock-env.mts'
import {
  emitWebSocketEvent,
  installWebSocketHandlingHooks,
  makeMockWebSocket,
  type MockWebSocketLike,
} from '../../test-helpers/src/mock-websocket.mts'

import type { Env } from '../types.mts'

const NativeResponse = globalThis.Response

// The Workers runtime accepts a 101 response that carries a `webSocket`. Node rejects the status
// and Bun drops the socket, so this stands in for the runtime.
class WorkersResponse extends NativeResponse {
  constructor(body?: BodyInit | null, init?: ResponseInit) {
    if (init?.status !== 101) {
      super(body, init)
      return
    }
    super(body, { ...init, status: 200 })
    Object.defineProperties(this, {
      status: { value: 101 },
      webSocket: { value: init.webSocket },
    })
  }
}

describe('WebSocket handling', () => {
  installWebSocketHandlingHooks()

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('returns the client socket of a WebSocket upgrade without adding headers', async () => {
    vi.stubGlobal('Response', WorkersResponse)
    const originWs = makeMockWebSocket()
    globalThis.fetch = vi.fn<VitestLooseMock>().mockResolvedValue({
      status: 101,
      webSocket: originWs,
    }) as unknown as typeof fetch

    const clientWs = makeMockWebSocket()
    const serverWs = makeMockWebSocket()
    ;(globalThis as any).WebSocketPair = function (this: Record<number, MockWebSocketLike>) {
      this[0] = clientWs
      this[1] = serverWs
    }

    const env: Env = {
      BACKEND_ORIGIN: 'https://backend.example.com',
      WEB_ORIGIN: 'http://localhost:3000',
      DEV_WEBSOCKET_PROXY: 'true',
    }

    const response = await worker.fetch(
      new Request('https://voucha.ai/_next/hmr', {
        headers: { Upgrade: 'websocket', Connection: 'Upgrade' },
      }),
      env,
      createContext(env),
    )

    expect(response.status).toBe(101)
    expect(response.webSocket).toBe(clientWs)
    expect([...response.headers.keys()]).toEqual([])
    expect(serverWs.accept).toHaveBeenCalled()
    expect(originWs.accept).toHaveBeenCalled()
  })

  it('bridges WebSocket message, close, and error events in both directions', async () => {
    const originWs = makeMockWebSocket()
    const clientWs = makeMockWebSocket()
    const serverWs = makeMockWebSocket()
    ;(globalThis as any).WebSocketPair = function (this: Record<number, MockWebSocketLike>) {
      this[0] = clientWs
      this[1] = serverWs
    }
    globalThis.fetch = vi.fn<VitestLooseMock>().mockResolvedValue({
      status: 101,
      webSocket: originWs,
    }) as unknown as typeof fetch

    const env: Env = {
      BACKEND_ORIGIN: 'https://backend.example.com',
      WEB_ORIGIN: 'http://localhost:3000',
      DEV_WEBSOCKET_PROXY: 'true',
    }

    await worker
      .fetch(
        new Request('https://voucha.ai/_next/hmr', {
          headers: { Upgrade: 'websocket', Connection: 'Upgrade' },
        }),
        env,
        createContext(env),
      )
      .catch(() => {})

    const clientBinaryMessage = new Uint8Array([1, 2, 3])
    const originBinaryMessage = new ArrayBuffer(3)
    emitWebSocketEvent(serverWs, 'message', { data: 'client-message' })
    emitWebSocketEvent(serverWs, 'message', { data: clientBinaryMessage })
    emitWebSocketEvent(originWs, 'message', { data: 'origin-message' })
    emitWebSocketEvent(originWs, 'message', { data: originBinaryMessage })
    emitWebSocketEvent(serverWs, 'close', { code: 1000, reason: 'client done' })
    emitWebSocketEvent(originWs, 'close', { code: 1001, reason: 'origin done' })
    emitWebSocketEvent(serverWs, 'error')
    emitWebSocketEvent(originWs, 'error')

    expect(originWs.send).toHaveBeenCalledWith('client-message')
    expect(originWs.send).toHaveBeenCalledWith(clientBinaryMessage)
    expect(serverWs.send).toHaveBeenCalledWith('origin-message')
    expect(serverWs.send).toHaveBeenCalledWith(originBinaryMessage)
    expect(originWs.close).toHaveBeenCalledWith(1000, 'client done')
    expect(serverWs.close).toHaveBeenCalledWith(1001, 'origin done')
    expect(originWs.close).toHaveBeenCalledWith()
    expect(serverWs.close).toHaveBeenCalledWith()
  })

  it('ignores bridge close and error callbacks when the opposite WebSocket is already closed', async () => {
    const originWs = makeMockWebSocket()
    const clientWs = makeMockWebSocket()
    const serverWs = makeMockWebSocket()
    originWs.close.mockImplementation(() => {
      throw new Error('origin already closed')
    })
    serverWs.close.mockImplementation(() => {
      throw new Error('server already closed')
    })
    ;(globalThis as any).WebSocketPair = function (this: Record<number, MockWebSocketLike>) {
      this[0] = clientWs
      this[1] = serverWs
    }
    globalThis.fetch = vi.fn<VitestLooseMock>().mockResolvedValue({
      status: 101,
      webSocket: originWs,
    }) as unknown as typeof fetch

    const env: Env = {
      BACKEND_ORIGIN: 'https://backend.example.com',
      WEB_ORIGIN: 'http://localhost:3000',
      DEV_WEBSOCKET_PROXY: 'true',
    }

    await worker
      .fetch(
        new Request('https://voucha.ai/_next/hmr', {
          headers: { Upgrade: 'websocket', Connection: 'Upgrade' },
        }),
        env,
        createContext(env),
      )
      .catch(() => {})

    expect(() => emitWebSocketEvent(serverWs, 'close', { code: 1000, reason: '' })).not.toThrow()
    expect(() => emitWebSocketEvent(originWs, 'close', { code: 1000, reason: '' })).not.toThrow()
    expect(() => emitWebSocketEvent(serverWs, 'error')).not.toThrow()
    expect(() => emitWebSocketEvent(originWs, 'error')).not.toThrow()
  })
})
