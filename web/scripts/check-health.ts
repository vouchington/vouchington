import { get, type IncomingMessage } from 'node:http'
import { text } from 'node:stream/consumers'

// Probe loopback directly without following redirects. A partially compiled AOT
// server can return an empty 200 (#8988), so require the app/healthz/page.tsx marker.
export async function isHealthPageRendered(port: number): Promise<boolean> {
  const response = await new Promise<IncomingMessage>((resolve, reject) => {
    get({ host: '127.0.0.1', port, path: '/healthz' }, resolve).on('error', reject)
  })
  const body = await text(response)
  return response.statusCode === 200 && body.includes('<span>ok</span>')
}

if (import.meta.main) {
  process.exitCode = (await isHealthPageRendered(Number(process.env.PORT))) ? 0 : 1
}
