import type supertest from 'supertest'
import { getAnonymousCacheGeneration } from '../../services/entity-cache/anonymous-cache-generation.mts'
import { createServer } from 'node:http'
import { listenOnLoopbackEphemeralPort } from 'vouchington-tooling/runner-port-policy'
import app, { createApiRequestGuardedListener } from '../../api/app.mts'
import { captureScopedTestQueries, type CapturedTestQuery } from '../query-capture.mts'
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

// Other tests may advance the shared generation between requests. Replay only
// after a generation change so an actual cache miss always fails the assertion.
export async function captureAnonymousRoutePair(
  path: string,
): Promise<{ cold: CapturedRoute; warm: CapturedRoute }> {
  let generation = await getAnonymousCacheGeneration()
  const cold = await captureRouteQueries(path)
  for (let attempt = 0; attempt < 3; attempt++) {
    const warm = await captureRouteQueries(path)
    const current = await getAnonymousCacheGeneration()
    if (current === generation) return { cold, warm }
    generation = current
    await captureRouteQueries(path)
  }
  throw new Error(`Anonymous cache generation kept changing for ${path}`)
}
