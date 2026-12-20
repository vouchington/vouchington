/**
 * Singleton instance of ServerRequest for Server Components
 */

import { ServerRequest } from '@vouchington/api-client'
import { fetchWithoutPrivateWorkerHeaders, resolveServerHeaders } from './request-headers'

function baseUrl() {
  return process.env.API_BASE_URL || process.env.NEXT_PUBLIC_API_BASE_URL || 'http://localhost:2900'
}

// ServerRequest supports JSON verbs only. Keep HEAD on the same viewer and cache policy.
export async function serverHead(path: string) {
  return fetchWithoutPrivateWorkerHeaders(baseUrl() + path, {
    method: 'HEAD',
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(3000),
    headers: await resolveServerHeaders({ headers: {} }),
  })
}

export const serverApi = new ServerRequest({
  baseUrl,
  fetch: fetchWithoutPrivateWorkerHeaders,
  fetchInit: { cache: 'no-store' },
  resolveHeaders: resolveServerHeaders,
})
