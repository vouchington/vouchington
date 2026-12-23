import { createECDH, randomBytes } from 'node:crypto'
import dns from 'node:dns'
import { createServer, type RequestListener } from 'node:http'
import { createServer as createSocketServer, type AddressInfo, type Server } from 'node:net'
import { UnsafeUrlError, validateUrl } from 'ssrf-guard/node'
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { sendWebPushNotification } from './index.mts'

vi.mock<typeof import('ssrf-guard/node')>(import('ssrf-guard/node'), async importActual => {
  const actual = await importActual()
  return { ...actual, validateUrl: vi.fn<typeof actual.validateUrl>(actual.validateUrl) }
})

// Local servers are loopback, which the guard refuses by design. The response tests answer the
// guard's one call with a loopback pin, so the real transport reaches them.
function pinNextSendToLoopback() {
  vi.mocked(validateUrl).mockResolvedValueOnce([{ address: '127.0.0.1', family: 4 }])
}

async function listen(server: Server): Promise<number> {
  const sockets = new Set<import('node:net').Socket>()
  server.on('connection', socket => sockets.add(socket.on('error', () => undefined)))
  await new Promise<void>(resolve => {
    server.listen(0, '127.0.0.1', () => resolve())
  })
  onTestFinished(() => {
    for (const socket of sockets) socket.destroy()
    server.close()
  })
  return (server.address() as AddressInfo).port
}

async function serve(listener: RequestListener) {
  pinNextSendToLoopback()
  return `http://example.com:${await listen(createServer(listener))}/push`
}

function send(
  endpoint: string,
  { deadlineMs = 2_000, signal = new AbortController().signal } = {},
) {
  const ecdh = createECDH('prime256v1')
  ecdh.generateKeys()
  const keys = {
    p256dh: ecdh.getPublicKey('base64url'),
    auth: randomBytes(16).toString('base64url'),
  }
  return sendWebPushNotification({ endpoint, keys }, '{"title":"hi"}', { deadlineMs, signal })
}

describe('sendWebPushNotification', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('refuses a literal private address without connecting', async () => {
    const onConnection = vi.fn<() => void>()
    const port = await listen(createSocketServer(onConnection))

    await expect(send(`https://127.0.0.1:${port}/push`)).rejects.toThrow(UnsafeUrlError)
    expect(onConnection).not.toHaveBeenCalled()
  })

  it('refuses a hostname that resolves to a private address without connecting', async () => {
    const onConnection = vi.fn<() => void>()
    const port = await listen(createSocketServer(onConnection))
    vi.spyOn(dns.promises, 'lookup').mockResolvedValue([
      { address: '127.0.0.1', family: 4 },
    ] as never)

    await expect(send(`https://example.com:${port}/push`)).rejects.toThrow(UnsafeUrlError)
    expect(onConnection).not.toHaveBeenCalled()
  })

  it('refuses plain HTTP', async () => {
    await expect(send('http://example.com/push')).rejects.toThrow(UnsafeUrlError)
  })

  it('POSTs the encrypted payload and resolves on success', async () => {
    const received = Promise.withResolvers<{ method?: string; length: number; ttl?: string }>()
    const endpoint = await serve((request, response) => {
      let length = 0
      request.on('data', (chunk: Buffer) => (length += chunk.length))
      request.on('end', () => {
        received.resolve({ method: request.method, length, ttl: request.headers.ttl as string })
        response.writeHead(201).end()
      })
    })

    await expect(send(endpoint)).resolves.toEqual({ statusCode: 201 })
    const request = await received.promise
    expect(request).toMatchObject({ method: 'POST', ttl: '2419200' })
    expect(request.length).toBeGreaterThan(0)
  })

  it.each([400, 404, 410, 429, 500])('rejects with status %s', async status => {
    const endpoint = await serve((_request, response) => response.writeHead(status).end())

    await expect(send(endpoint)).rejects.toMatchObject({ statusCode: status })
  })

  it('does not follow a redirect', async () => {
    const onRequest = vi.fn<() => void>()
    const endpoint = await serve((_request, response) => {
      onRequest()
      response.writeHead(307, { location: '/elsewhere' }).end()
    })

    await expect(send(endpoint)).rejects.toMatchObject({ statusCode: 307 })
    expect(onRequest).toHaveBeenCalledOnce()
  })

  it('discards an endless response body instead of buffering it', async () => {
    const closed = Promise.withResolvers<void>()
    const chunk = Buffer.alloc(64 * 1024)
    const endpoint = await serve((_request, response) => {
      response.writeHead(201)
      const write = () => {
        while (!response.destroyed && response.write(chunk));
      }
      response.on('drain', write)
      response.on('close', closed.resolve)
      write()
    })

    await expect(send(endpoint)).resolves.toEqual({ statusCode: 201 })
    await closed.promise
  })

  it('cuts off response headers that trickle past the deadline', async () => {
    pinNextSendToLoopback()
    const server = createSocketServer(socket => {
      socket.write('HTTP/1.1 201 Created\r\nx-slow: ')
      // Never idle long enough for a socket idle timeout to fire.
      // no-mistakes-disable-next-line forbidden-calls: the fake peer is what trickles, on a timer; the test awaits the send, not the timer.
      const timer = setInterval(() => socket.write('a'), 20)
      socket.on('close', () => clearInterval(timer))
    })
    const port = await listen(server)

    await expect(
      send(`http://example.com:${port}/push`, { deadlineMs: 200 }),
    ).rejects.toMatchObject({ name: 'TimeoutError' })
  })

  it('stops when the caller aborts', async () => {
    const abort = new AbortController()
    const endpoint = await serve(() => abort.abort())

    await expect(send(endpoint, { signal: abort.signal })).rejects.toMatchObject({
      name: 'AbortError',
    })
  })
})
