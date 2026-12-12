import { describe, expect, it } from 'vitest'
import { createVertexHttpFixture } from '@voucha/test-helpers/vertex-http'
import { createEmbedding } from './request.mts'

describe('Vertex embedding response failures', () => {
  it('reports the HTTP status without exposing the rejected embedding body', async () => {
    const fixture = createVertexHttpFixture()
    fixture.agent
      .get('https://aiplatform.us.rep.googleapis.com')
      .intercept({ method: 'POST', path: /:embedContent$/ })
      .reply(503, { error: 'private service details' })
    await expect(fixture.run(() => createEmbedding('synthetic query'))).rejects.toThrow(
      /^Vertex embedding request failed \(503\)$/,
    )
  })

  it('rejects a successful model HTTP response without documented embedding values', async () => {
    const fixture = createVertexHttpFixture()
    fixture.agent
      .get('https://aiplatform.us.rep.googleapis.com')
      .intercept({ method: 'POST', path: /:embedContent$/ })
      .reply(200, { embedding: {} })
    await expect(
      fixture.run(() =>
        createEmbedding('synthetic query', { intent: 'query', entityType: 'search' }),
      ),
    ).rejects.toThrow('Vertex embedding response did not include values')
  })
})
