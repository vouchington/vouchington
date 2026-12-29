import { join } from 'node:path'
import { once } from 'node:events'
import { writeFileSync, rmSync, existsSync } from 'node:fs'
import { createServer } from 'node:http'
import { request } from 'node:https'
import { pipeline } from 'node:stream/promises'
import { CreateBucketCommand, S3Client } from '@aws-sdk/client-s3'
import { startVouchaAwsEmulator } from './aws-emulator.mts'
import {
  assertLocal,
  buckets,
  clientOptions,
  connectionFile,
  containerPrefix,
  runtimeDir,
  relayPath,
} from '../../dev/local-s3.mts'

assertLocal(process.env)
const shutdown = new AbortController()
const stop = () => shutdown.abort()
for (const event of ['SIGTERM', 'SIGINT', 'SIGHUP', 'disconnect'] as const)
  process.once(event, stop)
if (!process.connected) throw new Error('Start local S3 through dev/servers')

const stopFile = join(runtimeDir, 's3.stop')
const monitor = setInterval(() => {
  if (existsSync(stopFile)) stop()
}, 250)
monitor.unref()
const emulator = await startVouchaAwsEmulator(shutdown.signal, containerPrefix)
const { endpoint, caPem, accessKeyId, secretAccessKey } = emulator
const options = clientOptions(emulator)
const server = createServer((req, res) => {
  const target = req.url ?? ''
  if (!relayPath(req.method, target, accessKeyId)) {
    res.writeHead(403).end()
    return
  }
  const headers: Record<string, string> = {}
  for (const name of ['content-type', 'content-length']) {
    const value = req.headers[name]
    if (typeof value === 'string') headers[name] = value
  }
  // Only the emulator verifies SigV4. Never pass cookies or authorization through.
  const upstream = request(
    endpoint + target,
    {
      method: req.method,
      headers,
      agent: options.requestHandler.httpsAgent,
      signal: shutdown.signal,
      timeout: 30000,
    },
    response => {
      if (response.statusCode !== 200) {
        response.resume()
        res.writeHead(403).end()
        return
      }
      res.setHeader('cache-control', 'no-store')
      for (const name of ['content-type', 'content-length', 'content-disposition', 'etag']) {
        const value = response.headers[name]
        if (value) res.setHeader(name, value)
      }
      void pipeline(response, res).catch(() => res.destroy())
    },
  )
  upstream.on('timeout', () => upstream.destroy())
  upstream.on('error', () => {
    if (!res.headersSent) res.writeHead(502).end()
    else res.destroy()
  })
  res.on('close', () => upstream.destroy())
  req.on('error', () => upstream.destroy())
  req.pipe(upstream)
})
let heartbeat: NodeJS.Timeout | undefined
try {
  const client = new S3Client(options)
  try {
    await Promise.all(
      Object.values(buckets).map(Bucket =>
        client.send(new CreateBucketCommand({ Bucket }), { abortSignal: shutdown.signal }),
      ),
    )
  } finally {
    client.destroy()
  }
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Local S3 relay unavailable')
  shutdown.signal.throwIfAborted()
  writeFileSync(
    connectionFile,
    JSON.stringify({ endpoint, caPem, accessKeyId, secretAccessKey, port: address.port }),
    { mode: 0o600, flag: 'wx' },
  )
  console.log('Local S3 is ready')
  heartbeat = setInterval(() => {
    const probe = request(
      `${endpoint}/__admin/health`,
      { ca: caPem, signal: AbortSignal.timeout(5000) },
      res => {
        res.resume()
        if (res.statusCode !== 200) stop()
      },
    )
    probe.on('error', stop)
    probe.end()
  }, 30000)
  await once(shutdown.signal, 'abort')
} finally {
  clearInterval(monitor)
  clearInterval(heartbeat)
  if (heartbeat && existsSync(connectionFile)) rmSync(connectionFile, { force: true })
  server.close()
  server.closeAllConnections()
  await emulator.stop()
  if (process.connected) process.disconnect?.()
}
