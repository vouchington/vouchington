import { describe, expect, it } from 'vitest'
import { createVertexHttpFixture } from '@voucha/test-helpers/vertex-http'
import { createVertexBatch, findVertexBatch, retrieveVertexBatch } from './provider.mts'

describe('Vertex batch HTTP contract', () => {
  it('submits JSONL in us and accepts the project number in the canonical resource name', async () => {
    const fixture = createVertexHttpFixture()
    const name = 'projects/123456/locations/us/batchPredictionJobs/synthetic-job'
    fixture.agent
      .get('https://aiplatform.us.rep.googleapis.com')
      .intercept({
        method: 'POST',
        path: '/v1/projects/synthetic-project/locations/us/batchPredictionJobs',
        body: JSON.stringify({
          displayName: 'voucha-synthetic-id',
          model: 'publishers/google/models/gemini-embedding-2',
          inputConfig: {
            instancesFormat: 'jsonl',
            gcsSource: { uris: ['gs://synthetic/input.jsonl'] },
          },
          outputConfig: {
            predictionsFormat: 'jsonl',
            gcsDestination: { outputUriPrefix: 'gs://synthetic/output/' },
          },
        }),
      })
      .reply(200, { name, state: 'JOB_STATE_PENDING' })
    await fixture.run(async () => {
      expect(
        await createVertexBatch(
          'synthetic-id',
          'gs://synthetic/input.jsonl',
          'gs://synthetic/output/',
          'gemini-embedding-2',
        ),
      ).toEqual({ name, state: 'JOB_STATE_PENDING' })
    })
  })
  const job = {
    name: 'projects/123456/locations/us/batchPredictionJobs/synthetic-job',
    state: 'JOB_STATE_RUNNING',
  }
  function lookup(pages: object[]) {
    const fixture = createVertexHttpFixture()
    const query = new URLSearchParams({
      filter: 'display_name="voucha-synthetic-id"',
      pageSize: '2',
    })
    for (const [index, page] of pages.entries()) {
      if (index) query.set('pageToken', `opaque +/${index}`)
      fixture.agent
        .get('https://aiplatform.us.rep.googleapis.com')
        .intercept({
          method: 'GET',
          path: `/v1/projects/synthetic-project/locations/us/batchPredictionJobs?${query.toString()}`,
        })
        .reply(200, page)
    }
    return fixture.run(() => findVertexBatch('synthetic-id'))
  }
  it('recovers a unique match between empty pages', async () => {
    expect(
      await lookup([
        { nextPageToken: 'opaque +/1' },
        { batchPredictionJobs: [job], nextPageToken: 'opaque +/2' },
        {},
      ]),
    ).toEqual(job)
  })
  it('rejects matches split across pages', async () => {
    await expect(
      lookup([
        { batchPredictionJobs: [job], nextPageToken: 'opaque +/1' },
        { batchPredictionJobs: [job] },
      ]),
    ).rejects.toThrow('Multiple Vertex jobs')
  })
  it('does not treat a truncated search as a missing receipt', async () => {
    await expect(
      lookup(Array.from({ length: 5 }, (_, index) => ({ nextPageToken: `opaque +/${index + 1}` }))),
    ).rejects.toThrow('page limit')
  })
  it('rejects another project or multiple job path segments before HTTP', async () => {
    createVertexHttpFixture()
    await expect(
      retrieveVertexBatch('projects/other/locations/us/batchPredictionJobs/job'),
    ).rejects.toThrow('does not belong')
    await expect(
      retrieveVertexBatch('projects/123456/locations/us/batchPredictionJobs/job/extra'),
    ).rejects.toThrow('does not belong')
  })
})
