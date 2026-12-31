import type { GenerateJsonRequest } from '@vouchington/ai/providers'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { createGcsTestBucket } from '@voucha/test-helpers/gcs-emulator'
import { getGcsEmulatorEndpoint } from '@voucha/test-helpers/gcs-emulator-endpoint'
import { createVertexHttpFixture } from '@voucha/test-helpers/vertex-http'
import { downloadGcsObject, uploadGcsFile } from './gcs.mts'
import { GoogleBatchApiError } from './google-http.mts'
import { pollGeminiTextBatch, submitGeminiTextBatch } from './gemini-text.mts'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { geminiConfig } from '@services/ai-usage/gemini-config'

const model = 'gemini-3.5-flash'
const request = {
  instructions: 'Decide.',
  input: 'Green',
  schemaName: 'decision',
  schema: { type: 'object', properties: { match: { type: 'boolean' } }, required: ['match'] },
  parse: (value: unknown) => value,
  maxOutputTokens: 100,
}
const name = 'projects/123456/locations/us/batchPredictionJobs/text-job'

describe('Gemini text batches', () => {
  it.each([
    [401, true],
    [403, false],
  ] as const)(
    'preserves credential rejection %i during batch submission (storage=%s)',
    async (status, storage) => {
      onTestFinished(overrideDynamicConfigFieldsForTest(geminiConfig, { enabled: true }))
      const fixture = createVertexHttpFixture()
      fixture.agent
        .get('https://storage.googleapis.com')
        .intercept({ method: 'POST', path: /\/upload\/storage\/v1\/b\/[^/]+\/o\?/ })
        .reply(storage ? status : 200, {})
      if (!storage) {
        fixture.agent
          .get('https://aiplatform.us.rep.googleapis.com')
          .intercept({ method: 'POST', path: /\/batchPredictionJobs$/ })
          .reply(status, {})
      }
      const batch = { id: randomUUID(), model, requests: new Map([['case', request]]) }
      const submitted = fixture.run(() => submitGeminiTextBatch(batch))
      await expect(submitted).rejects.toBeInstanceOf(GoogleBatchApiError)
      await expect(submitted).rejects.toMatchObject({ status, storage })
      // Cached tokens can leave the fixture's persistent auth mocks unused.
      expect(fixture.agent.pendingInterceptors().filter(mock => !mock.persist)).toEqual([])
    },
  )

  it('rejects empty and oversized inputs before uploading', async () => {
    onTestFinished(overrideDynamicConfigFieldsForTest(geminiConfig, { enabled: true }))
    const requests = new Map<string, GenerateJsonRequest<unknown>>()
    const batch = { id: randomUUID(), model, requests }
    await expect(submitGeminiTextBatch(batch)).rejects.toThrow('request count')
    requests.set('large', { ...request, input: 'x'.repeat(8 * 1024 * 1024) })
    await expect(submitGeminiTextBatch(batch)).rejects.toThrow('byte limit')
  })

  it.each([
    ['JOB_STATE_PARTIALLY_SUCCEEDED', 'completed_at'],
    ['JOB_STATE_CANCELLED', 'cancelled_at'],
  ])('preserves billed results and identifies omitted keys for %s', async (state, status) => {
    onTestFinished(overrideDynamicConfigFieldsForTest(geminiConfig, { enabled: true }))
    const endpoint = getGcsEmulatorEndpoint()
    const bucket = `gemini-${randomUUID()}`
    await createGcsTestBucket(endpoint, bucket)
    const fixture = createVertexHttpFixture({ gcsEmulator: true })
    fixture.agent.enableNetConnect(new URL(endpoint).host)
    vi.stubEnv('VERTEX_BATCH_BUCKET', bucket)
    const batch = {
      id: randomUUID(),
      model,
      requests: new Map([
        ['ok', request],
        ['failed', request],
        ['bad-answer', request],
        ['omitted', request],
      ]),
    }
    const prefix = `gemini-text/${batch.id}/`
    const uri = `gs://${bucket}/${prefix}`
    const vertex = fixture.agent.get('https://aiplatform.us.rep.googleapis.com')
    vertex
      .intercept({
        method: 'POST',
        path: '/v1/projects/synthetic-project/locations/us/batchPredictionJobs',
        body: JSON.stringify({
          displayName: `voucha-text-${batch.id}`,
          model: `publishers/google/models/${model}`,
          inputConfig: { instancesFormat: 'jsonl', gcsSource: { uris: [`${uri}input.jsonl`] } },
          outputConfig: {
            predictionsFormat: 'jsonl',
            gcsDestination: { outputUriPrefix: `${uri}output/` },
          },
        }),
      })
      .reply(200, { name, state: 'JOB_STATE_PENDING' })
    vertex.intercept({ method: 'GET', path: `/v1/${name}` }).reply(200, {
      name,
      state,
      outputInfo: { gcsOutputDirectory: `${uri}output/job` },
    })
    await fixture.run(async () => {
      const receipt = await submitGeminiTextBatch(batch, endpoint)
      expect(receipt).toBe(name)
      const input = await downloadGcsObject(`${prefix}input.jsonl`, endpoint)
      const lines = (await input.text())
        .trim()
        .split('\n')
        .map(line => JSON.parse(line) as unknown)
      expect(lines).toMatchObject([
        {
          key: 'ok',
          request: {
            contents: [{ role: 'user', parts: [{ text: 'Green' }] }],
            generationConfig: { responseJsonSchema: request.schema },
          },
        },
        { key: 'failed' },
        { key: 'bad-answer' },
        { key: 'omitted' },
      ])
      await uploadGcsFile(
        join(import.meta.dirname, 'fixtures/gemini-text-output.jsonl'),
        `${prefix}output/job/predictions.jsonl`,
        endpoint,
      )
      const poll = await pollGeminiTextBatch(batch, receipt, endpoint)
      expect(poll).toMatchObject({ state, status, missingKeys: ['omitted'] })
      const rows = []
      for await (const row of poll.results!) rows.push(row)
      expect(rows).toMatchObject([
        { key: 'failed', error: 'provider-failure' },
        {
          key: 'bad-answer',
          error: {
            code: 'invalid-response',
            billedResponse: { serviceTier: 'batch', usage: { inputTokens: 5 } },
          },
        },
        {
          key: 'ok',
          result: {
            serviceTier: 'batch',
            responseId: `${batch.id}:ok`,
            usage: { inputTokens: 6, outputTokens: 3 },
            output: { match: true },
          },
        },
      ])
    })
  })

  it.each([
    ['missing', [], 'Missing Gemini batch results'],
    ['duplicate', ['ok'], 'Unexpected or duplicate Gemini result key'],
    ['unsubmitted', ['unknown'], 'Unexpected or duplicate Gemini result key'],
  ] as const)('rejects a %s key before returning results', async (_reason, extraKeys, message) => {
    const fixture = createVertexHttpFixture()
    fixture.agent
      .get('https://aiplatform.us.rep.googleapis.com')
      .intercept({ method: 'GET', path: `/v1/${name}` })
      .reply(200, { name, state: 'JOB_STATE_SUCCEEDED' })
    const storage = fixture.agent.get('https://storage.googleapis.com')
    const body = ['ok', ...extraKeys]
      .map(key => JSON.stringify({ key, response: { responseId: key } }))
      .join('\n')
    storage.intercept({ method: 'GET', path: /\/o\?/ }).reply(200, {
      items: [
        {
          name: 'gemini-text/strict/output/results.jsonl',
          generation: '1',
          size: String(body.length),
        },
      ],
    })
    storage.intercept({ method: 'GET', path: /results\.jsonl\?/ }).reply(200, body)
    await fixture.run(async () => {
      await expect(
        pollGeminiTextBatch(
          {
            id: 'strict',
            model,
            requests: new Map([
              ['ok', request],
              ['omitted', request],
            ]),
          },
          name,
        ),
      ).rejects.toThrow(message)
    })
  })

  it.each([
    undefined,
    { gcsOutputDirectory: 'gs://synthetic-embeddings/gemini-text/cancelled/output/job' },
  ])(
    'reports omitted keys on cancellation with an empty listing and outputInfo %j',
    async outputInfo => {
      const fixture = createVertexHttpFixture()
      fixture.agent
        .get('https://aiplatform.us.rep.googleapis.com')
        .intercept({ method: 'GET', path: `/v1/${name}` })
        .reply(200, {
          name,
          state: 'JOB_STATE_CANCELLED',
          outputInfo,
          completionStats: { successfulCount: '0' },
        })
      fixture.agent
        .get('https://storage.googleapis.com')
        .intercept({ method: 'GET', path: /\/o\?/ })
        .reply(200, {})
      await fixture.run(async () => {
        const poll = await pollGeminiTextBatch(
          { id: 'cancelled', model, requests: new Map([['ok', request]]) },
          name,
        )
        expect(poll).toMatchObject({ status: 'cancelled_at', missingKeys: ['ok'] })
        expect((await poll.results!.next()).done).toBe(true)
      })
    },
  )

  it('rejects an empty export when Vertex reports completed inferences', async () => {
    const fixture = createVertexHttpFixture()
    fixture.agent
      .get('https://aiplatform.us.rep.googleapis.com')
      .intercept({ method: 'GET', path: `/v1/${name}` })
      .reply(200, { name, state: 'JOB_STATE_CANCELLED', completionStats: { successfulCount: '1' } })
    fixture.agent
      .get('https://storage.googleapis.com')
      .intercept({ method: 'GET', path: /\/o\?/ })
      .reply(200, {})
    await fixture.run(async () => {
      await expect(
        pollGeminiTextBatch({ id: 'missing', model, requests: new Map([['ok', request]]) }, name),
      ).rejects.toThrow('no output objects')
    })
  })

  it('rejects mixed response schemas before uploading an input file', async () => {
    onTestFinished(overrideDynamicConfigFieldsForTest(geminiConfig, { enabled: true }))
    const fixture = createVertexHttpFixture()
    const { uploads } = fixture.batchCreationResponses()
    const requests = new Map<string, GenerateJsonRequest<unknown>>([
      ['one', request],
      ['two', { ...request, schema: { type: 'object', properties: { city: { type: 'string' } } } }],
    ])
    await fixture.run(async () => {
      await expect(submitGeminiTextBatch({ id: 'mixed', model, requests })).rejects.toThrow(
        'one response schema',
      )
      expect(uploads).not.toHaveBeenCalled()
    })
  })

  it('rejects a result directory belonging to a different job before any storage read', async () => {
    const fixture = createVertexHttpFixture()
    fixture.agent
      .get('https://aiplatform.us.rep.googleapis.com')
      .intercept({ method: 'GET', path: `/v1/${name}` })
      .reply(200, {
        name,
        state: 'JOB_STATE_SUCCEEDED',
        outputInfo: { gcsOutputDirectory: 'gs://synthetic-embeddings/gemini-text/other/output/' },
      })
    await fixture.run(async () => {
      await expect(
        pollGeminiTextBatch({ id: 'mine', model, requests: new Map([['ok', request]]) }, name),
      ).rejects.toThrow('outside its job prefix')
    })
  })

  it('rejects Pro before uploading a platform batch', async () => {
    onTestFinished(overrideDynamicConfigFieldsForTest(geminiConfig, { enabled: true }))
    await expect(
      submitGeminiTextBatch({
        id: 'no-pro',
        model: 'gemini-3.1-pro-preview',
        requests: new Map([['one', request]]),
      }),
    ).rejects.toMatchObject({ code: 'unsupported-parameter' })
  })

  it('refuses new submissions before contacting Google while disabled', async () => {
    onTestFinished(overrideDynamicConfigFieldsForTest(geminiConfig, { enabled: false }))
    await expect(
      submitGeminiTextBatch({ id: 'disabled', model, requests: new Map([['ok', request]]) }),
    ).rejects.toMatchObject({ code: 'client-unavailable' })
  })
})
