import { MessageChannel } from 'node:worker_threads'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createContext } from '../../test-helpers/src/mock-env.mts'
import { dispatchToCachedOrigin } from '../cache-dispatch.mts'

describe('broken home fills through dispatchToCachedOrigin', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it.each([
    [200_000, 'fast'],
    [200_000, 'slow'],
    [1024 * 1024 + 4000, 'fast'],
    [1024 * 1024 + 4000, 'slow'],
  ] as const)(
    'preserves complete nonce batches on a broken %i-byte home fill for a %s reader',
    async (size, speed) => {
      const placeholder = 'placeholder-secret-at-least-32-chars'
      const env = { CACHE_PLACEHOLDER_NONCE: placeholder, WEB_ORIGIN: 'https://web.example.com' }
      const cspNonce = 'visitor-nonce'
      const html =
        `<!DOCTYPE html><html><head><script nonce="${placeholder}"></script></head><body>`.padEnd(
          size,
          '0123456789',
        )
      const bytes = new TextEncoder().encode(html)
      const err = new TypeError('origin disconnected')
      let offset = 0
      const stream = new ReadableStream<Uint8Array>({
        pull(controller) {
          if (offset >= bytes.length) return controller.error(err)
          controller.enqueue(bytes.subarray(offset, offset + 8192))
          offset += 8192
        },
      })
      const origin = new Response(stream, {
        headers: {
          'content-type': 'text/html',
          'cache-control': 'private, no-cache, no-store, max-age=0, must-revalidate',
          'x-voucha-public-document': 'home',
        },
      })
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(origin)
      const response = await dispatchToCachedOrigin({
        audience: 'anon',
        botTier: null,
        context: createContext(env),
        env,
        cspNonce,
        target: 'web',
        dispatchUrl: new URL('https://voucha.ai/'),
        edgeSession: { kind: 'anon-passthrough' },
        ip: null,
        isProduction: false,
        isRsc: false,
        method: 'GET',
        requestId: 'test-request-id',
      })
      let received = ''
      const decoder = new TextDecoder()
      // A slow reader accepts the next chunk only after the previous one
      // has crossed an asynchronous message channel.
      const { port1, port2 } = new MessageChannel()
      const sink = new WritableStream<Uint8Array>({
        write(chunk) {
          if (speed === 'fast') {
            received += decoder.decode(chunk)
            return undefined
          }
          return new Promise<void>(resolve => {
            port2.once('message', (data: Uint8Array) => {
              received += decoder.decode(data)
              resolve()
            })
            port1.postMessage(chunk)
          })
        },
      })
      try {
        await expect(response.body!.pipeTo(sink)).rejects.toBe(err)
      } finally {
        port1.close()
        port2.close()
      }
      const expected = html.replace(placeholder, cspNonce)
      // A future rewrite may also flush the final partial batch on error.
      const batch = 16 * 1024
      expect(received.length).toBeGreaterThanOrEqual(expected.length - (expected.length % batch))
      expect(received).toBe(expected.slice(0, received.length))
    },
  )
})
