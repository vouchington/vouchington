import { dynamicConfigRegistry } from '@services/dynamic-config-admin'
import { withIsolatedDynamicConfigForTest } from '@voucha/test-helpers/isolated-dynamic-config'
import { embeddingThresholdsConfig } from '@services/embeddings/thresholds'
import { describe, it, expect, onTestFinished } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import { createTestUser, createTestTopic, makeRandomEmbedding } from '@voucha/test-helpers'
import {
  getTopicEmbeddingData,
  updateTopicEmbeddingData,
} from '@voucha/test-helpers/entities/topics'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { evalConfig } from '@services/evals/config'
import { removeEvalSet } from '../../test-helpers/data-stores/psql/eval-runs.mts'

const path = '/api/v1/embedding-calibration'
const field = 'topic_distance'

async function seedTopics() {
  const embedding = makeRandomEmbedding()
  for (let i = 0; i < 2; i++) {
    const topic = await createTestTopic()
    await updateTopicEmbeddingData({
      topicId: topic.id,
      inputSha256: (
        (await getTopicEmbeddingData(topic.id)) as { gemini_embedding_2_content_sha256: Buffer }
      ).gemini_embedding_2_content_sha256,
      embedding,
      tokens: 1,
    })
  }
}

describe('admin embedding calibration', () => {
  it('rejects an authenticated non-admin before sampling', async () => {
    onTestFinished(overrideDynamicConfigFieldsForTest(evalConfig, { admin_enabled: true }))
    const request = createRequest()
    await request.authenticateAs(await createTestUser())
    await request.post(`${path}/samples`).send({ field }).expect(403)
  })
  it('records human decisions separately from initial hints', async () => {
    onTestFinished(
      overrideDynamicConfigFieldsForTest(evalConfig, { admin_enabled: true, max_cases: 6 }),
    )
    const request = createRequest()
    await request.authenticateAs(await createTestUser({ administrator: true }))
    const initial = await request.get(path).query({ field }).expect(200)
    expect(initial.body.setId).toBeNull()
    await seedTopics()
    const sample = await request.post(`${path}/samples`).send({ field }).expect(200)
    onTestFinished(async () => {
      await removeEvalSet(sample.body.setId)
    })
    const pair = sample.body.rows[0]
    expect(pair.label).toBeNull()
    const labelled = await request
      .post(`${path}/labels`)
      .send({ field, id: pair.id, label: 'same' })
      .expect(200)
    expect(labelled.body.rows).toContainEqual(
      expect.objectContaining({ id: pair.id, label: 'same' }),
    )

    expect(labelled.body.rateScope).toBe('sample')
    const threshold = labelled.body.suggestion.threshold
    expect(threshold).toBeGreaterThan(0)
    const apply = (value: number) =>
      request.post(`${path}/applied-thresholds`).send({ field, threshold: value })
    await apply(0).expect(409)
    const entry = dynamicConfigRegistry.get('embedding-thresholds')!
    await withIsolatedDynamicConfigForTest(entry, async config => {
      await config.setFields({ topic_distance: 0 })
      await apply(threshold).expect(200)
      const history = await request
        .get('/api/v1/dynamic-config/namespaces/embedding-thresholds/history')
        .expect(200)
      expect(history.body.history).toContainEqual(
        expect.objectContaining({
          next_fields: expect.objectContaining({
            calibrationSetId: sample.body.setId,
            calibrationPredicted: 1,
            calibrationRelevant: 1,
            calibrationPrecision: 1,
            calibrationRecall: 1,
          }),
        }),
      )
    })
    // Exercise idempotent apply locally. Playwright verifies a persisted change.
    onTestFinished(
      overrideDynamicConfigFieldsForTest(embeddingThresholdsConfig, { topic_distance: threshold }),
    )
    const result = await apply(threshold).expect(200)
    expect(result.body.current).toBe(threshold)
    const refreshed = await request.get(path).query({ field }).expect(200)
    expect(refreshed.body.current).toBe(threshold)
  })
})
