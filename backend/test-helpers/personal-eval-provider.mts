import { createFetchSafeTestServer } from './fetch-safe-test-server.mts'

export async function installPersonalEvalProvider() {
  const provider = await createFetchSafeTestServer((request, response) => {
    if (
      request.method !== 'GET' ||
      request.url !== '/v1/models/gpt-6-luna' ||
      request.headers.authorization !== 'Bearer playwright-evals-1234'
    ) {
      response.writeHead(401).end()
      return
    }
    response
      .writeHead(200, { 'content-type': 'application/json' })
      .end(JSON.stringify({ id: 'gpt-6-luna', object: 'model' }))
  })
  process.env.OPENAI_BASE_URL = provider.url('/v1')
  provider.server.unref()
  return provider
}
