import { get, type IncomingMessage } from 'node:http'
import { text } from 'node:stream/consumers'

// Probe loopback directly without following redirects. A partially compiled AOT
// server can return an empty 200 (#8988), so require the app/healthz/page.tsx marker.
const response = await new Promise<IncomingMessage>((resolve, reject) => {
  get({ host: '127.0.0.1', port: process.env.PORT, path: '/healthz' }, resolve).on('error', reject)
})
if (response.statusCode !== 200 || !(await text(response)).includes('<span>ok</span>')) {
  throw new Error(`Web health page failed to render (HTTP ${response.statusCode})`)
}
