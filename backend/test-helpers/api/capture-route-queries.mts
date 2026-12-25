import { randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import type supertest from 'supertest'
import { vi } from 'vitest'
import * as anonymousCache from '../../services/entity-cache/anonymous-cache-generation.mts'
import { listenOnLoopbackEphemeralPort } from '../ephemeral-listener.mts'
import app, { createApiRequestGuardedListener } from '../../api/app.mts'
import { captureScopedTestQueries, type CapturedTestQuery } from '../query-capture.mts'
import { settleCacheFills } from '../settle-cache-fills.mts'
import { createRequest } from './server.mts'
import { profileRequestQueries } from './request-query-profile.mts'

type CapturedRoute = { response: supertest.Response; queries: CapturedTestQuery[] }

// The shared HTTP listener runs outside the supertest caller's async context.
// Start capture at ingress so the scope includes only this request.
async function captureRouteQueries(path: string) {
  const listener = createApiRequestGuardedListener(app.callback())
  const capture = Promise.withResolvers<CapturedTestQuery[]>()
  await using server = createServer((req, res) => {
    capture.resolve(
      captureScopedTestQueries(() =>
        profileRequestQueries(req, res, () => listener(req, res), app),
      ),
    )
  })
  const address = await listenOnLoopbackEphemeralPort(server)
  const [response, queries] = await Promise.all([
    createRequest(address).get(path).expect(200),
    capture.promise,
  ])
  return { response, queries }
}

/**
 * Pins this process to a private anonymous cache generation until disposed. Legal removals in other
 * test processes advance the shared one, which would turn a warm read into a miss (#9816). Later
 * requests in the same scope still read what the captured pairs cached.
 */
export function isolateAnonymousCache() {
  const generation = vi
    .spyOn(anonymousCache, 'getAnonymousCacheGeneration')
    .mockResolvedValue(randomUUID())
  return {
    async captureRoutePair(path: string): Promise<{ cold: CapturedRoute; warm: CapturedRoute }> {
      const cold = await settleCacheFills(() => captureRouteQueries(path))
      const warm = await captureRouteQueries(path)
      return { cold, warm }
    },
    [Symbol.dispose]: () => generation.mockRestore(),
  }
}
