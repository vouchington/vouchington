import { subscribe } from 'node:diagnostics_channel'
import { type ClientSend, ServerApiRequests } from './server-api-requests.mts'

// Only Playwright's standalone Next server loads this module. resolveServerHeaders forwards
// the Worker's document ID to the API client. Memoized fetches never send headers.
const backend = process.env.API_BASE_URL
if (!backend) throw new Error('Missing Playwright API_BASE_URL')
const requests = new ServerApiRequests()
subscribe('undici:client:sendHeaders', event => requests.record(event as ClientSend, backend))
