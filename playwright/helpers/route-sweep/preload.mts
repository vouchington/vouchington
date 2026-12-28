import type { IncomingMessage } from 'node:http'
import { subscribe } from 'node:diagnostics_channel'
import { type ClientSend, ServerApiRequests } from './server-api-requests.mts'

// Only Playwright's standalone Next server loads this module. resolveServerHeaders forwards
// the Worker's document ID to the API client. Memoized fetches never send headers.
const backend = process.env.API_BASE_URL
if (!backend) throw new Error('Missing Playwright API_BASE_URL')
const requests = new ServerApiRequests()
subscribe('http.server.request.start', event => {
  const { request } = event as { request: IncomingMessage }
  if (request.method !== 'GET' || request.url?.startsWith('/_next/')) return
  const id = request.headers['x-request-id']
  if (typeof id === 'string') requests.begin(id)
})
subscribe('undici:client:sendHeaders', event => requests.record(event as ClientSend, backend))
